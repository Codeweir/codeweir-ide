import { CodeweirError } from './errors';
import { Obj, str } from './json';
import { McpClient, ServerInfo } from './mcpClient';
import { Attached, CreatedTask, Decode, Delegated, TaskDetail, TaskFilter, TaskList } from './model';

/**
 * The task tools, typed.
 *
 * A tool answer with `isError` becomes a {@link CodeweirError} whose message is
 * the tool's text — the console's `message`, verbatim — and whose code is
 * `structuredContent.error` (`scope_missing`, `gates_open`, `draft_open`, …).
 */
export class CodeweirApi {
  constructor(readonly mcp: McpClient) {}

  server(): Promise<ServerInfo> {
    return this.mcp.initialize();
  }

  toolNames(): Promise<string[]> {
    return this.mcp.listTools();
  }

  async listTasks(project: string | undefined, filter: TaskFilter, limit?: number): Promise<TaskList> {
    const args: Obj = {};
    if (project !== undefined) args.project = project;
    args.state = filter.wire;
    if (limit !== undefined) args.limit = limit;
    return Decode.taskList(await this.call('list_tasks', args));
  }

  async getTask(id: number): Promise<TaskDetail> {
    return Decode.taskDetail(await this.call('get_task', { task: id }));
  }

  async createTask(project: string, request: string): Promise<CreatedTask> {
    return Decode.created(await this.call('create_task', { project, request }));
  }

  async delegateTask(id: number, note: string | undefined): Promise<Delegated> {
    const args: Obj = { task: id };
    if (note !== undefined && note.trim() !== '') args.note = note.trim();
    return Decode.delegated(await this.call('delegate_task', args));
  }

  async attachDraft(id: number, branch: string): Promise<Attached> {
    return Decode.attached(await this.call('attach_draft', { task: id, branch }));
  }

  private async call(tool: string, args: Obj): Promise<Obj> {
    const result = await this.mcp.callTool(tool, args);
    const structured = result.structured;
    if (result.isError) {
      const message =
        result.text.trim() !== ''
          ? result.text
          : (structured && (str(structured, 'message') ?? str(structured, 'error'))) ?? `${tool} failed.`;
      throw new CodeweirError(message, structured && str(structured, 'error'), structured);
    }
    if (!structured) {
      throw new CodeweirError(
        `The Codeweir MCP server answered ${tool} without structured content. It may predate the task tools (Wave 105).`,
      );
    }
    return structured;
  }
}
