pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "SekerChatAndroid"

include(":app")
include(":core:model")
include(":core:network")
include(":core:realtime")
include(":core:database")
include(":core:data")
include(":core:ui")
include(":core:notifications")
include(":feature:auth")
include(":feature:channels")
include(":feature:messages")
include(":feature:attendance")
include(":feature:settings")
include(":feature:extra")
