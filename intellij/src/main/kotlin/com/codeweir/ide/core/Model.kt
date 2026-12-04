package com.codeweir.ide.core

import com.google.gson.JsonObject

// The console's `/ide` answers (CONTRACTS.md §127.3), as the MCP tools return
// them in `structuredContent`. Decoding is by hand over Gson's tree so that a
// null, a missing key and an unknown key all degrade instead of failing.

/** `list_tasks` `state` (§127.3.1). */
enum class TaskFilter(val wire: String, val label: String) {
    OPEN("open", "Open"),
    MINE("mine", "Mine"),
    NEEDS_DRAFT("needs_draft", "Needs a draft"),
    ALL("all", "All");

    override fun toString() = label
}

/** A gate someone must decide: `waiting_on` and `review_gate`. */
data class GateRef(
    val gate: Int,
    val name: String,
    val role: String?,
    val holders: List<String>,
    val status: String?,
) {
    /** "Tural H." or, when nobody holds the role, the role. */
    val who: String get() = holders.joinToString(", ").ifEmpty { role ?: "nobody yet" }
}

data class Draft(
    val mrIid: Long?,
    val webUrl: String?,
    val origin: String?,
    val state: String?,
    val sourceBranch: String? = null,
    val targetBranch: String? = null,
    val attachedBy: String? = null,
    /** What the draft says it did about each obligation (§127.13.3): `Compliance: [tag] addressed in <file>; …`. */
    val complianceSummary: String? = null,
)

data class TaskRow(
    val id: Long,
    val title: String,
    val risk: String?,
    val status: String?,
    val project: String?,
    val waitingOn: GateRef?,
    val draft: Draft?,
    val updatedAt: String?,
    val url: String?,
)

data class TaskList(val tasks: List<TaskRow>, val truncated: Boolean)

data class ProjectRef(val id: Long?, val name: String, val repoUrl: String?, val targetBranch: String?)

data class Gate(
    val gate: Int,
    val name: String,
    val role: String?,
    val status: String,
    val holders: List<String>,
    val decidedBy: String?,
    val decidedAt: String?,
    val note: String?,
)

/** §127.3.2: three different answers, not one with optional fields. */
enum class StoriesState { ABSENT, READY, UNPARSED, UNKNOWN }

data class Story(val n: Int, val title: String, val ac: List<String>, val confidence: Double?, val note: String?)

data class Stories(val state: StoriesState, val summary: String?, val items: List<Story>)

data class Spec(val text: String, val truncated: Boolean)

/** A regulation the client enabled and the task's record was made under: GDPR · 2016/679. */
data class Framework(val id: String, val name: String, val version: String?) {
    val label: String get() = listOfNotNull(name, version).joinToString(" · ")
}

/** The task's G10 (Compliance review) decision, when there is one. */
data class ComplianceGate(val status: String, val decidedBy: String?, val decidedAt: String?)

/**
 * One requirement the change must meet (§124.5): the `accepted` ones once G10
 * approved, the `proposed` ones before. [tag] is the §124.2 citation, verbatim.
 */
data class Obligation(
    val tag: String,
    val framework: String?,
    val ref: String?,
    val title: String,
    val obligation: String?,
    val guidance: String?,
    val acceptance: String?,
    /** `must` or `should`; another value is shown as it came. */
    val severity: String?,
    val status: String?,
)

/** An obligation no story covers yet, from the Compliance Analyst (§125.3). */
data class ComplianceGap(val tag: String, val note: String)

/** §127.13.1: an empty list of obligations is two different answers. */
enum class ComplianceState {
    /** There are obligations to meet. */
    OBLIGATIONS,

    /** Nothing applies; [Compliance.notApplicable] says why. */
    NOT_APPLICABLE,

    /** There was a record, and every obligation on it was removed. */
    ALL_REMOVED,
}

/** `get_task`'s `compliance` (§127.13.1). Absent altogether (null on the task) when there is no record. */
data class Compliance(
    val frameworks: List<Framework>,
    val dataCategories: List<String>,
    val g10: ComplianceGate?,
    val obligations: List<Obligation>,
    val gaps: List<ComplianceGap>,
    val notApplicable: String?,
) {
    val state: ComplianceState
        get() = when {
            obligations.isNotEmpty() -> ComplianceState.OBLIGATIONS
            notApplicable != null -> ComplianceState.NOT_APPLICABLE
            else -> ComplianceState.ALL_REMOVED
        }
}

/** `can.attach` / `can.delegate`: the door's checks, evaluated now. */
data class Check(val ok: Boolean, val reason: String?, val message: String?)

data class TaskDetail(
    val id: Long,
    val title: String,
    val request: String,
    val risk: String?,
    val status: String?,
    val createdBy: String?,
    val createdAt: String?,
    val url: String?,
    val project: ProjectRef?,
    val gates: List<Gate>,
    val waitingOn: GateRef?,
    val stories: Stories,
    val spec: Spec?,
    val draft: Draft?,
    val draftStep: String,
    val draftStepNote: String?,
    val reviewGate: GateRef?,
    val canAttach: Check,
    val canDelegate: Check,
    /** Null when the task has no compliance record (§127.13.1), or the console predates it. */
    val compliance: Compliance? = null,
)

data class CreatedTask(val id: Long, val title: String?, val status: String?, val url: String?, val next: String?)

data class Delegated(val queued: Boolean, val task: Long?, val next: String?)

data class Attached(
    val result: String,
    val mrIid: Long?,
    val webUrl: String?,
    val sourceBranch: String?,
    val targetBranch: String?,
    val files: Int?,
    val added: Int?,
    val removed: Int?,
    val reviewGate: GateRef?,
    val draftStep: String?,
    val url: String?,
    val next: String?,
)

object Decode {
    fun taskList(o: JsonObject) = TaskList(o.objects("tasks").mapNotNull(::taskRow), o.bool("truncated") == true)

    fun taskRow(o: JsonObject): TaskRow? {
        val id = o.long("id") ?: return null
        return TaskRow(
            id = id,
            title = o.str("title") ?: "#$id",
            risk = o.str("risk"),
            status = o.str("status"),
            project = o.str("project"),
            waitingOn = o.obj("waiting_on")?.let(::gateRef),
            draft = o.obj("draft")?.let(::draft),
            updatedAt = o.str("updated_at"),
            url = o.str("url"),
        )
    }

    fun taskDetail(o: JsonObject): TaskDetail {
        val id = o.long("id") ?: throw CodeweirException("get_task answered without a task id.")
        val can = o.obj("can")
        return TaskDetail(
            id = id,
            title = o.str("title") ?: "#$id",
            request = o.str("request").orEmpty(),
            risk = o.str("risk"),
            status = o.str("status"),
            createdBy = o.str("created_by"),
            createdAt = o.str("created_at"),
            url = o.str("url"),
            project = o.obj("project")?.let { p ->
                p.str("name")?.let { ProjectRef(p.long("id"), it, p.str("repo_url"), p.str("target_branch")) }
            },
            gates = o.objects("gates").mapNotNull(::gate),
            waitingOn = o.obj("waiting_on")?.let(::gateRef),
            stories = stories(o.obj("stories")),
            spec = o.obj("spec")?.let { s -> s.str("text")?.let { Spec(it, s.bool("truncated") == true) } },
            draft = o.obj("draft")?.let(::draft),
            draftStep = o.obj("draft_step")?.str("status") ?: "absent",
            draftStepNote = o.obj("draft_step")?.str("note"),
            reviewGate = o.obj("review_gate")?.let(::gateRef),
            canAttach = check(can?.obj("attach")),
            canDelegate = check(can?.obj("delegate")),
            compliance = o.obj("compliance")?.let(::compliance),
        )
    }

    /** §127.13.1. The three states are kept apart: see [Compliance.state]. */
    fun compliance(o: JsonObject) = Compliance(
        frameworks = o.objects("frameworks").mapNotNull { f ->
            val id = f.str("id") ?: return@mapNotNull null
            Framework(id, f.str("name") ?: id, f.text("version"))
        },
        dataCategories = o.strings("data_categories"),
        g10 = o.obj("g10")?.let { g -> g.str("status")?.let { ComplianceGate(it, g.str("decided_by"), g.str("decided_at")) } },
        obligations = o.objects("obligations").mapNotNull(::obligation),
        gaps = o.objects("gaps").mapNotNull { g -> g.text("tag")?.let { ComplianceGap(it, g.str("note").orEmpty()) } },
        notApplicable = o.text("not_applicable"),
    )

    private fun obligation(o: JsonObject): Obligation? {
        val framework = o.str("framework")
        val ref = o.str("ref")
        // The tag is §124.2's `[<framework id>:<ref>]`; rebuilt only if a console leaves it out.
        val tag = o.text("tag")
            ?: if (framework != null && ref != null) "[$framework:$ref]" else return null
        return Obligation(
            tag = tag,
            framework = framework,
            ref = ref,
            title = o.str("title").orEmpty(),
            obligation = o.text("obligation"),
            guidance = o.text("guidance"),
            acceptance = o.text("acceptance"),
            severity = o.str("severity"),
            status = o.str("status"),
        )
    }

    fun stories(o: JsonObject?): Stories {
        if (o == null) return Stories(StoriesState.ABSENT, null, emptyList())
        val state = when (o.str("state")) {
            "absent" -> StoriesState.ABSENT
            "ready" -> StoriesState.READY
            "unparsed" -> StoriesState.UNPARSED
            else -> StoriesState.UNKNOWN
        }
        val items = o.objects("items").mapIndexed { i, s ->
            Story(s.int("n") ?: (i + 1), s.str("title").orEmpty(), s.strings("ac"), s.double("confidence"), s.str("note"))
        }
        return Stories(state, o.str("summary"), items)
    }

    fun created(o: JsonObject) = CreatedTask(
        id = o.long("id") ?: throw CodeweirException("create_task answered without a task id."),
        title = o.str("title"),
        status = o.str("status"),
        url = o.str("url"),
        next = o.str("next"),
    )

    fun delegated(o: JsonObject) = Delegated(o.bool("queued") == true, o.long("task"), o.str("next"))

    fun attached(o: JsonObject) = Attached(
        result = o.str("result") ?: "linked",
        mrIid = o.long("mr_iid"),
        webUrl = o.str("web_url"),
        sourceBranch = o.str("source_branch"),
        targetBranch = o.str("target_branch"),
        files = o.int("files"),
        added = o.int("added"),
        removed = o.int("removed"),
        reviewGate = o.obj("review_gate")?.let(::gateRef),
        draftStep = o.str("draft_step"),
        url = o.str("url"),
        next = o.str("next"),
    )

    private fun gateRef(o: JsonObject): GateRef? {
        val gate = o.int("gate") ?: return null
        return GateRef(gate, o.str("name") ?: "G$gate", o.str("role"), o.strings("holders"), o.str("status"))
    }

    private fun gate(o: JsonObject): Gate? {
        val gate = o.int("gate") ?: return null
        return Gate(
            gate, o.str("name") ?: "G$gate", o.str("role"), o.str("status") ?: "pending", o.strings("holders"),
            o.str("decided_by"), o.str("decided_at"), o.str("note"),
        )
    }

    private fun draft(o: JsonObject) = Draft(
        mrIid = o.long("mr_iid"),
        webUrl = o.str("web_url"),
        origin = o.str("origin"),
        state = o.str("state"),
        sourceBranch = o.str("source_branch"),
        targetBranch = o.str("target_branch"),
        attachedBy = o.str("attached_by"),
        complianceSummary = o.text("compliance_summary"),
    )

    /** An older console without `can` allows everything; the door still decides. */
    private fun check(o: JsonObject?) =
        if (o == null) Check(true, null, null) else Check(o.bool("ok") != false, o.str("reason"), o.str("message"))
}
