plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Each cloud build gets a higher number, so a new build always installs over the old one.
val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

// A fingerprint of the app's own code, worked out by the cloud build. The in-app
// updater compares it with the newest release to tell "only the look changed"
// (applied silently) from "the app itself changed" (needs an install).
val nativeHash = System.getenv("NATIVE_HASH") ?: "dev"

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
        versionName = "1.0.$buildNumber"
        buildConfigField("String", "NATIVE_HASH", "\"$nativeHash\"")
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
        buildConfig = true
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

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")
}
