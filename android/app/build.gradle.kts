import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
}

// The app has the same version as the game.
val game = rootDir.resolve("..")
val gameVersion = (JsonSlurper().parse(game.resolve("package.json")) as Map<*, *>)["version"] as String
val (major, minor, patch) = gameVersion.split(".").map { it.toInt() }

android {
    namespace = "io.github.jameztinkez.unitingspace"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "io.github.jameztinkez.unitingspace"
        minSdk = 26
        targetSdk = 36
        versionCode = major * 10000 + minor * 100 + patch
        versionName = gameVersion
    }

    buildTypes {
        // A test copy can sit beside the real one, with a game of its own.
        debug {
            applicationIdSuffix = ".test"
            versionNameSuffix = "-test"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // The finished game, just as it goes on the website.
    sourceSets["main"].assets.directories.add(game.resolve("dist").path)
}

val gameIsBuilt = tasks.register("gameIsBuilt") {
    val page = game.resolve("dist/index.html")
    doLast { check(page.exists()) { "Build the game first: npm run build" } }
}
tasks.named("preBuild") { dependsOn(gameIsBuilt) }

dependencies {
    implementation("androidx.core:core:1.17.0")
    implementation("androidx.webkit:webkit:1.15.0")
}
