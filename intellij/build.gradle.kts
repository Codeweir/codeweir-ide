import org.jetbrains.kotlin.gradle.dsl.JvmDefaultMode
import org.jetbrains.kotlin.gradle.dsl.KotlinVersion

plugins {
    id("org.jetbrains.kotlin.jvm") version "2.2.21"
    id("org.jetbrains.intellij.platform") version "2.19.0"
}

group = "com.codeweir"
version = providers.gradleProperty("pluginVersion").get()

repositories {
    mavenCentral()
    intellijPlatform {
        defaultRepositories()
    }
}

dependencies {
    intellijPlatform {
        intellijIdeaCommunity(providers.gradleProperty("platformVersion"))
        bundledPlugins("Git4Idea", "org.jetbrains.plugins.terminal")
    }
    testImplementation("junit:junit:4.13.2")
}

kotlin {
    jvmToolchain(21)
    compilerOptions {
        // 2024.3 ships the Kotlin 2.0 standard library: never call newer API.
        apiVersion = KotlinVersion.KOTLIN_2_0
        languageVersion = KotlinVersion.KOTLIN_2_0
        // Implement the platform's Kotlin interfaces through JVM default methods,
        // as the platform does; otherwise every class gets bridges into the
        // interfaces' internal and deprecated defaults.
        jvmDefault = JvmDefaultMode.NO_COMPATIBILITY
    }
}

intellijPlatform {
    // The settings page is one form; nothing to index for Search Everywhere.
    buildSearchableOptions = false
    pluginConfiguration {
        version = project.version.toString()
        ideaVersion {
            sinceBuild = providers.gradleProperty("pluginSinceBuild")
            untilBuild = provider { null }
        }
    }
    pluginVerification {
        ides {
            // The platform built against (sinceBuild), already on disk. recommended()
            // adds the newest IDEs too, at about 1.5 GB of download each.
            current()
        }
    }
}

// The plugin reads its own version from codeweir.properties (CodeweirService):
// no IDE API is needed for it.
tasks.processResources {
    val stamped = providers.gradleProperty("pluginVersion")
    inputs.property("version", stamped)
    filesMatching("codeweir.properties") { expand("version" to stamped.get()) }
}
