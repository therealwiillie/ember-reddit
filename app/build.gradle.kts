plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The version people see, such as 1.6. It lives in version.txt at the top of the
// project and is raised by hand with every update.
val versionLabel = rootProject.file("version.txt").readText().trim()

// A hidden counter that only ever goes up. Android and the in-app updater use it to
// tell which of two builds is newer; it is not shown as the version.
val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

// A fingerprint of the app's own code, worked out by the cloud build. The in-app
// updater compares it with the newest release to tell "only the look changed"
// (applied silently) from "the app itself changed" (needs an install).
val nativeHash = System.getenv("NATIVE_HASH") ?: "dev"

// Ember Beta says which test version of this version it is: "1.33 beta 2". The cloud build
// counts them (tools/release.py); a build by hand is beta 0.
val betaNumber = (System.getenv("BETA_NUMBER") ?: "0").toInt()

// The signing key is not kept in the repository. The cloud build writes it here
// from the SIGNING_KEY_BASE64 secret. Without it, a throwaway key is used, which
// is fine for test builds but cannot update an installed copy.
val signingKey = file("ember-signing.keystore")

android {
    namespace = "app.ember.reader"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.ember.reader"
        minSdk = 26
        targetSdk = 35
        versionCode = buildNumber
        versionName = versionLabel
        // (A resource and not a constant in the code: see ThisApp in Edition.kt.)
        resValue("string", "native_hash", nativeHash)
    }

    // Two apps from the same code. "live" is Ember, which everyone has. "beta" is Ember
    // Beta, which stands beside it on a phone to try a version before it goes live.
    //
    // They may differ in what is written here and in src/beta/res (the name and the icon),
    // and in nothing else: there is no src/beta/java and no src/live, and no constant in the
    // code says which one it is. So the code of the two is the same to the last byte, and
    // what was tried in Ember Beta is what everyone gets. tools/same_code.py checks it.
    flavorDimensions += "edition"
    productFlavors {
        create("live") {
            dimension = "edition"
        }
        create("beta") {
            dimension = "edition"
            applicationIdSuffix = ".beta"
            versionNameSuffix = " beta $betaNumber"
        }
    }

    // Every build must be signed with the same key, or Android refuses to install
    // it over the copy already on the phone.
    signingConfigs {
        getByName("debug") {
            if (signingKey.exists()) {
                storeFile = signingKey
                storePassword = "android"
                keyAlias = "ember"
                keyPassword = "android"
            }
        }
    }

    buildFeatures {
        buildConfig = false
        resValues = true
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

// Kotlin writes the name of a "module" into the code. By itself that would be another one for
// each edition (ember_liveDebug, ember_betaDebug), and their code has to be the same.
afterEvaluate {
    tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinJvmCompile>().configureEach {
        compilerOptions.moduleName.set("ember")
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    implementation("androidx.drawerlayout:drawerlayout:1.2.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.viewpager2:viewpager2:1.1.0")
    implementation("androidx.annotation:annotation-experimental:1.4.1")

    // The full-screen viewer: a real video player (picture and sound together, from
    // Reddit's HLS or DASH stream), a picture loader that also plays GIFs, and the
    // network client both of them and the downloader share.
    val media3 = "1.8.0"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-exoplayer-dash:$media3")
    implementation("androidx.media3:media3-ui:$media3")
    implementation("io.coil-kt:coil:2.7.0")
    implementation("io.coil-kt:coil-gif:2.7.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
}
