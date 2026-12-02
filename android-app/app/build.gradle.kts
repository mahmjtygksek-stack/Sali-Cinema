plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val saliPackageText = rootProject.file("../package.json").readText()
fun saliPackageString(key: String): String = Regex("\\\"$key\\\"\\s*:\\s*\\\"([^\\\"]+)\\\"")
    .find(saliPackageText)?.groupValues?.get(1)
    ?: error("package.json içinde $key bulunamadı")
fun saliPackageInt(key: String): Int = Regex("\\\"$key\\\"\\s*:\\s*(\\d+)")
    .find(saliPackageText)?.groupValues?.get(1)?.toInt()
    ?: error("package.json içinde $key bulunamadı")

fun releaseSecret(propertyName: String, environmentName: String): String? =
    providers.gradleProperty(propertyName).orNull?.takeIf(String::isNotBlank)
        ?: providers.environmentVariable(environmentName).orNull?.takeIf(String::isNotBlank)

val releaseKeystorePath = releaseSecret("sali.release.keystore", "SALI_ANDROID_KEYSTORE_PATH")
val releaseKeystorePassword = releaseSecret("sali.release.storePassword", "SALI_ANDROID_KEYSTORE_PASSWORD")
val releaseKeyAlias = releaseSecret("sali.release.keyAlias", "SALI_ANDROID_KEY_ALIAS")
val releaseKeyPassword = releaseSecret("sali.release.keyPassword", "SALI_ANDROID_KEY_PASSWORD")
val releaseSigningConfigured = listOf(
    releaseKeystorePath,
    releaseKeystorePassword,
    releaseKeyAlias,
    releaseKeyPassword
).all { !it.isNullOrBlank() } && releaseKeystorePath?.let { file(it).isFile } == true

android {
    namespace = "com.salicinema.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.salicinema.app"
        minSdk = 26
        targetSdk = 35
        versionCode = saliPackageInt("androidVersionCode")
        versionName = saliPackageString("androidVersion")

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables.useSupportLibrary = true
    }

    signingConfigs {
        if (releaseSigningConfigured) {
            create("release") {
                storeFile = file(requireNotNull(releaseKeystorePath))
                storePassword = releaseKeystorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        release {
            // Keep release bytecode intact until the release-only startup suite is
            // exercised on a physical device. R8 was enabled without matching keep
            // rules and could strip Retrofit/Gson startup types, causing an immediate
            // crash only in the distributed APK.
            isMinifyEnabled = false
            isShrinkResources = false
            signingConfig = signingConfigs.findByName("release")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    splits {
        abi {
            isEnable = true
            reset()
            // Allow x86 emulator verification without changing the shipped phone ABI.
            val releaseBuild = gradle.startParameter.taskNames.any { it.contains("release", ignoreCase = true) }
            include(if (releaseBuild) "arm64-v8a" else providers.gradleProperty("sali.testAbi").getOrElse("arm64-v8a"))
            isUniversalApk = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    testOptions {
        animationsDisabled = true
        unitTests.isReturnDefaultValues = true
    }

    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
}

tasks.configureEach {
    if (name in setOf("packageRelease", "assembleRelease", "bundleRelease", "installRelease")) {
        doFirst {
            check(releaseSigningConfigured) {
                "Release imzasi eksik. SALI_ANDROID_KEYSTORE_PATH, " +
                    "SALI_ANDROID_KEYSTORE_PASSWORD, SALI_ANDROID_KEY_ALIAS ve " +
                    "SALI_ANDROID_KEY_PASSWORD ortam degiskenlerini tanimla."
            }
        }
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.05.01"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.navigation:navigation-compose:2.9.0")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.9.0")
    implementation("androidx.datastore:datastore-preferences:1.1.7")

    implementation("io.coil-kt.coil3:coil-compose:3.2.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.2.0")
    implementation("com.squareup.retrofit2:retrofit:2.11.0")
    implementation("com.squareup.retrofit2:converter-gson:2.11.0")
    implementation("com.squareup.okhttp3:logging-interceptor:4.12.0")

    implementation("org.videolan.android:libvlc-all:3.6.5")
    implementation("androidx.media3:media3-exoplayer:1.9.0")
    implementation("androidx.media3:media3-exoplayer-hls:1.9.0")
    implementation("androidx.media3:media3-ui:1.9.0")

    debugImplementation("androidx.compose.ui:ui-tooling")
    debugImplementation("androidx.compose.ui:ui-test-manifest")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")

    androidTestImplementation(platform("androidx.compose:compose-bom:2025.05.01"))
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test:rules:1.6.1")
    androidTestImplementation("androidx.compose.ui:ui-test-junit4")
    androidTestImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
}




