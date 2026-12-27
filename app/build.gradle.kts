plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.abhinavxt.loopwise"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "com.abhinavxt.loopwise"
        minSdk = 30
        targetSdk = 37
        versionCode = 7
        versionName = "1.5.1"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    // Release signing comes from environment variables (set by the GitHub Actions workflow
    // from repository secrets). Without them, release builds fall back to the debug key.
    val releaseKeystore = System.getenv("LOOPWISE_KEYSTORE_FILE")?.takeIf { it.isNotBlank() }
    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = file(releaseKeystore)
                storePassword = System.getenv("LOOPWISE_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("LOOPWISE_KEY_ALIAS")
                keyPassword = System.getenv("LOOPWISE_KEY_PASSWORD")
            }
        }
    }

    packaging {
        // GraalVM native-image config from the Claude SDK: Android never reads it.
        resources.excludes += "META-INF/native-image/**"
        // Compress the code in the APK: the Claude SDK makes it large, and the APK is a download.
        dex.useLegacyPackaging = true
    }
    buildTypes {
        release {
            signingConfig = signingConfigs.getByName(if (releaseKeystore != null) "release" else "debug")
            proguardFiles("proguard-rules.pro")
            optimization {
                enable = true
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    buildFeatures {
        compose = true
    }
}

dependencies {
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.browser)
    implementation(libs.anthropic.java)
    testImplementation(libs.junit)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.junit)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    debugImplementation(libs.androidx.compose.ui.tooling)
}