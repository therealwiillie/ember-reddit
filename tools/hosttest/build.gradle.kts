// Checks for the pieces that find pictures and videos on other sites
// (app/src/main/java/app/ember/reader/hosts). They are compiled here by themselves,
// without Android, and run against made-up answers shaped like the ones each site
// gives: no site is contacted. Run with:  gradle -q -p tools/hosttest run
plugins {
    kotlin("jvm") version "2.0.21"
    application
}
sourceSets { main { kotlin.srcDir("../../app/src/main/java/app/ember/reader/hosts") } }
dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.json:json:20240303")
}
application { mainClass.set("HostTestKt") }
