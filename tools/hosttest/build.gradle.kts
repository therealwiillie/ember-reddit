// Checks for the pieces that find pictures and videos on other sites
// (app/src/main/java/app/ember/reader/hosts), and for the setup file that Settings
// exports and imports (Setup.kt), and for the last cleaning of a page sample
// (Sample.kt), for the list of what you have opened (ReadMarks.kt, ReadStore.kt, ReadList.kt), for
// when a video has the phone's sound (SoundKeeper.kt) and when it may be seen
// (VideoShape.kt), for YouTube links opened inside Ember (TubeLink.kt, TubeLayout.kt,
// TubeErrors.kt, CarryOn.kt, YouTubeChoice.kt), for what Send feedback sends
// (Feedback.kt), for how the themes are laid out in their picker (ThemeShelf.kt), for what they have of their own besides colours (Touches.kt), and for the list of what changed in every version (Changes.kt). They
// are compiled here by themselves, without Android, and run against made-up answers
// shaped like the ones each site gives: no site is contacted. Setup.kt asks two of the app's screens for a few names, and Sample.kt
// asks Android to take an address apart; SetupFakes.kt and AndroidFakes.kt in
// src/main/kotlin stand in for those. The list of what you have opened is kept by
// Android's own database, SQLite: fakes/Sqlite.kt answers to Android's names and passes
// everything on to the real SQLite, so those checks run on real database files.
// Run with:  gradle -q -p tools/hosttest run
plugins {
    kotlin("jvm") version "2.0.21"
    application
}
sourceSets {
    main {
        kotlin.srcDir("../../app/src/main/java/app/ember/reader")
        // From the app only these; from this folder the checks and the stand-ins.
        kotlin.include("hosts/**", "FeedLayout.kt", "ThumbSide.kt", "HideRead.kt", "HiddenNames.kt", "Setup.kt", "Sample.kt",
            "ReadMarks.kt", "ReadStore.kt", "ReadList.kt", "SoundKeeper.kt", "VideoShape.kt", "Changes.kt",
            "TubeLink.kt", "TubeLayout.kt", "TubeErrors.kt", "CarryOn.kt", "YouTubeChoice.kt", "Feedback.kt", "ThemeShelf.kt", "Touches.kt", "Elements.kt",
            "HostTest.kt", "SetupTest.kt", "HiddenTest.kt", "SampleTest.kt", "ReadTest.kt", "SoundTest.kt", "ShapeTest.kt", "ChangesTest.kt",
            "TubeTest.kt", "FeedbackTest.kt", "ShelfTest.kt", "TouchTest.kt",
            "SetupFakes.kt", "AndroidFakes.kt", "fakes/**")
    }
}
dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.json:json:20240303")
    implementation("org.xerial:sqlite-jdbc:3.46.1.3")
    runtimeOnly("org.slf4j:slf4j-nop:2.0.13")
}
application { mainClass.set("HostTestKt") }
