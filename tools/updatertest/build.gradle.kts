// Who gets which update. The updater in the app (Updater.kt, Edition.kt) and the updaters of
// all versions that were ever published are compiled here by themselves, without Android, and
// run on a made-up GitHub that holds betas and live versions (UpdaterTest.kt says what is
// checked). Nothing reaches the real GitHub.
//
//   published.py             gets the code of every published version out of the history
//   ../test_release.py       plays betas and live versions through tools/release.py, the very
//                            tool that publishes them, and writes down what GitHub answers
//   src/main/kotlin/fakes    stands in for the parts of Android the updater uses: files,
//                            settings, messages, and the installer with its rules
//
// The history has to be there with its tags (git fetch --tags). Run with:
//   gradle -q -p tools/updatertest run
plugins {
    kotlin("jvm") version "2.0.21"
    application
}

val published = layout.buildDirectory.dir("published")
val story = layout.buildDirectory.dir("story")

val getPublished = tasks.register<Exec>("getPublished") {
    commandLine("python3", "published.py", published.get().asFile.path)
    outputs.upToDateWhen { false }
}
val tellStory = tasks.register<Exec>("tellStory") {
    commandLine("python3", "../test_release.py", "--story", story.get().asFile.path)
    outputs.upToDateWhen { false }
}

sourceSets {
    main {
        kotlin.srcDir("../../app/src/main/java/app/ember/reader")
        kotlin.srcDir(published)
        // From the app only these; from this folder and the history everything.
        kotlin.exclude { entry -> entry.file.path.contains("/app/src/main/") && !entry.isDirectory && entry.name !in setOf("Updater.kt", "Edition.kt", "Changes.kt") }
    }
}
tasks.compileKotlin { dependsOn(getPublished) }

dependencies {
    implementation("org.json:json:20240303")
}
application { mainClass.set("UpdaterTestKt") }
tasks.named<JavaExec>("run") {
    dependsOn(tellStory)
    args(story.get().asFile.path)
}
