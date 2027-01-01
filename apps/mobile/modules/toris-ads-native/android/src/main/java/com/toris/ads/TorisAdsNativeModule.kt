package com.toris.ads

import android.content.Context
import android.content.pm.PackageManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TorisAdsNativeModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext)

  private fun metaData(key: String): String {
    val info = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
    return info.metaData?.getString("toris.levelplay.$key")?.takeIf { it.startsWith("id:") }?.removePrefix("id:") ?: ""
  }

  override fun definition() = ModuleDefinition {
    Name("TorisAdsNative")

    Function("config") {
      mapOf(
        "appKey" to metaData("app_key"),
        "banner" to metaData("banner_id"),
        "testLab" to (Settings.System.getString(context.contentResolver, "firebase.test.lab") == "true"),
        "mac" to false,
      )
    }
  }
}
