package com.jaiz.jivanos

import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

/**
 * Pure JVM unit test enforcing Android 12+ explicit android:exported rules:
 * every <activity>, <activity-alias>, <service>, and <receiver> declaring an
 * <intent-filter> must explicitly specify android:exported="true" or "false".
 */
class AndroidManifestExportedTest {

    private val componentTags = listOf("activity", "activity-alias", "service", "receiver")

    private fun locateManifest(): File {
        val candidates = listOf(
            File("src/main/AndroidManifest.xml"),
            File("app/src/main/AndroidManifest.xml"),
            File("../src/main/AndroidManifest.xml")
        )
        return candidates.firstOrNull { it.exists() }
            ?: error("AndroidManifest.xml not found in expected project paths: ${candidates.map { it.path }}")
    }

    @Test
    fun allComponentsWithIntentFilter_declareExplicitExportedFlag() {
        val manifest = locateManifest()
        val factory = DocumentBuilderFactory.newInstance().apply {
            isNamespaceAware = true
        }
        val doc = factory.newDocumentBuilder().parse(manifest)
        val androidNs = "http://schemas.android.com/apk/res/android"
        val missingExported = mutableListOf<String>()

        for (tag in componentTags) {
            val nodes = doc.getElementsByTagName(tag)
            for (i in 0 until nodes.length) {
                val el = nodes.item(i) as? Element ?: continue
                val intentFilters = el.getElementsByTagName("intent-filter")
                if (intentFilters.length > 0) {
                    val exportedAttr = el.getAttributeNS(androidNs, "exported")
                        .ifEmpty { el.getAttribute("android:exported") }
                    if (exportedAttr != "true" && exportedAttr != "false") {
                        val name = el.getAttributeNS(androidNs, "name")
                            .ifEmpty { el.getAttribute("android:name") }
                        missingExported.add("<$tag android:name=\"$name\">")
                    }
                }
            }
        }

        if (missingExported.isNotEmpty()) {
            fail(
                "Android 12+ requires explicit android:exported=\"true|false\" on components with <intent-filter>: " +
                    missingExported.joinToString(", ")
            )
        }
        assertTrue(manifest.exists())
    }
}
