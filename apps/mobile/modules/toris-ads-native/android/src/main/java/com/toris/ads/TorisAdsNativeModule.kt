package com.toris.ads

import android.content.Context
import android.content.pm.PackageManager
import android.provider.Settings
import android.telephony.TelephonyManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale
import java.util.TimeZone

private val CONSENT_REGIONS = setOf(
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT",
  "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO", "GB", "CH",
)

class TorisAdsNativeModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext)

  private fun metaData(key: String): String {
    val info = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
    return info.metaData?.getString("toris.levelplay.$key")?.takeIf { it.startsWith("id:") }?.removePrefix("id:") ?: ""
  }

  private fun inConsentRegion(): Boolean {
    val phone = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
    val regions = listOf(phone?.simCountryIso, phone?.networkCountryIso, Locale.getDefault().country)
    return regions.any { (it ?: "").uppercase(Locale.ROOT) in CONSENT_REGIONS } ||
      TimeZone.getDefault().id.startsWith("Europe/")
  }

  override fun definition() = ModuleDefinition {
    Name("TorisAdsNative")

    Function("config") {
      mapOf(
        "appKey" to metaData("app_key"),
        "banner" to metaData("banner_id"),
        "testLab" to (Settings.System.getString(context.contentResolver, "firebase.test.lab") == "true"),
        "mac" to false,
        "eea" to inConsentRegion(),
      )
    }
  }
}
