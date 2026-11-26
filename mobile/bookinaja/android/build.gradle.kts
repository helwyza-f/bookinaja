allprojects {
    repositories {
        google()
        mavenCentral()
    }
}

val newBuildDir: Directory =
    rootProject.layout.buildDirectory
        .dir("../../build")
        .get()
rootProject.layout.buildDirectory.value(newBuildDir)

subprojects {
    val newSubprojectBuildDir: Directory = newBuildDir.dir(project.name)
    project.layout.buildDirectory.value(newSubprojectBuildDir)
}
subprojects {
    project.evaluationDependsOn(":app")
}

// Fix clean-build untuk plugin campuran Java+Kotlin (mis. google_sign_in_android:
// GoogleSignInPlugin.java memakai Messages.kt/FlutterError). Pada AGP 9 / Built-in
// Kotlin, task compile*JavaWithJavac bisa jalan tanpa output Kotlin di classpath
// saat build dari nol → "cannot find symbol". Paksa Java bergantung pada task
// Kotlin sibling-nya & tambahkan output Kotlin ke classpath. Modul tanpa Kotlin
// dilewati (kotlinTask == null).
subprojects {
    tasks.withType<org.gradle.api.tasks.compile.JavaCompile>().configureEach {
        val kotlinTask = tasks.findByName(name.replace("JavaWithJavac", "Kotlin"))
        if (kotlinTask != null) {
            dependsOn(kotlinTask)
            // Modul tanpa sumber Java punya classpath null → tak perlu difix.
            // Modul dgn Java (mis. google_sign_in_android) classpath-nya sudah
            // di-set AGP → tambahkan output Kotlin agar javac menemukannya.
            val cp = classpath
            if (cp != null) {
                classpath = cp + kotlinTask.outputs.files
            }
        }
    }
}

// Plugin yang memasang compileSdk = 37 (mis. permission_handler_android 14.x)
// dicari AGP sebagai "android-37", padahal SDK terpasang "android-37.0" →
// "Failed to find target with hash string 'android-37'". Samakan dgn modul app:
// set compileSdkMinor = 0 untuk library ber-compileSdk 37.
subprojects {
    val fixCompileSdk = {
        extensions.findByType(com.android.build.api.dsl.LibraryExtension::class.java)?.let { ext ->
            if (ext.compileSdk == 37) ext.compileSdkMinor = 0
        }
    }
    if (state.executed) fixCompileSdk() else afterEvaluate { fixCompileSdk() }
}

tasks.register<Delete>("clean") {
    delete(rootProject.layout.buildDirectory)
}
