// Checks for the pieces that find pictures and videos on other sites
// (app/src/main/java/app/ember/reader/hosts), and for the setup file that Settings
// exports and imports (Setup.kt), and for the last cleaning of a page sample
// (Sample.kt), for the list of what you have opened (ReadMarks.kt, ReadList.kt), for
// when a video has the phone's sound (SoundKeeper.kt) and when it may be seen
// (VideoShape.kt), for YouTube links opened inside Ember (TubeLink.kt, TubeLayout.kt,
// TubeErrors.kt, CarryOn.kt, YouTubeChoice.kt), for what Send feedback sends
// (Feedback.kt), and for the list of what changed in every version (Changes.kt). They
// are compiled here by themselves, without Android, and run against made-up answers
// shaped like the ones each site gives: no site is contacted. Setup.kt asks two of the app's screens for a few names, and Sample.kt
// asks Android to take an address apart; SetupFakes.kt and AndroidFakes.kt in
// src/main/kotlin stand in for those.
// Run with:  gradle -q -p tools/hosttest run
plugins {
    kotlin("jvm") version "2.0.21"
    application
}
sourceSets {
    main {
        kotlin.srcDir("../../app/src/main/java/app/ember/reader")
        // From the app only these; from this folder the checks and the stand-ins.
        kotlin.include("hosts/**", "FeedLayout.kt", "HiddenNames.kt", "Setup.kt", "Sample.kt",
            "ReadMarks.kt", "ReadList.kt", "SoundKeeper.kt", "VideoShape.kt", "Changes.kt",
            "TubeLink.kt", "TubeLayout.kt", "TubeErrors.kt", "CarryOn.kt", "YouTubeChoice.kt", "Feedback.kt",
            "HostTest.kt", "SetupTest.kt", "HiddenTest.kt", "SampleTest.kt", "ReadTest.kt", "SoundTest.kt", "ShapeTest.kt", "ChangesTest.kt",
            "TubeTest.kt", "FeedbackTest.kt",
            "SetupFakes.kt", "AndroidFakes.kt")
    }
}
dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.json:json:20240303")
}
application { mainClass.set("HostTestKt") }
