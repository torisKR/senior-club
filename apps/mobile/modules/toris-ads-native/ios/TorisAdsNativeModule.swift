import ExpoModulesCore
import Foundation

private let consentRegions: Set<String> = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT",
  "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO", "GB", "CH",
]

public class TorisAdsNativeModule: Module {
  private func value(_ key: String) -> String {
    let found = Bundle.main.object(forInfoDictionaryKey: key) as? String ?? ""
    // An unset xcconfig variable stays as "$(NAME)".
    return found.hasPrefix("$(") ? "" : found
  }

  public func definition() -> ModuleDefinition {
    Name("TorisAdsNative")

    Function("config") { () -> [String: Any] in
      var mac = ProcessInfo.processInfo.isMacCatalystApp
      if #available(iOS 14.0, *) { mac = mac || ProcessInfo.processInfo.isiOSAppOnMac }
      return [
        "appKey": self.value("TorisLevelPlayAppKey"),
        "banner": self.value("TorisLevelPlayBannerId"),
        "testLab": false,
        "mac": mac,
        "eea": consentRegions.contains(Locale.current.regionCode ?? "") || TimeZone.current.identifier.hasPrefix("Europe/"),
      ]
    }
  }
}
