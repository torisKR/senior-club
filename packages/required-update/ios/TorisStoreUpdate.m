// Compile once in the iOS application target with ARC and StoreKit.framework.
#import <Foundation/Foundation.h>
#import <TargetConditionals.h>

#if (TARGET_OS_OSX && TORIS_UPDATE_OFFLINE_TEST) || \
    (TARGET_OS_IOS && !TARGET_OS_MACCATALYST && !TARGET_OS_SIMULATOR && !DEBUG && !QA && !TORIS_QA && !TORIS_DISABLE_STORE_UPDATE)

static BOOL Matches(id value, NSString *pattern) {
    return [value isKindOfClass:NSString.class] && [value length] < 256 &&
        [value rangeOfString:pattern options:NSRegularExpressionSearch].length == [value length] &&
        [value length] > 0;
}

static NSString *Country(NSString *code) {
    if (!Matches(code, @"[A-Z]{3}")) return nil;
    NSString *region = [NSLocale localeWithLocaleIdentifier:[@"und_" stringByAppendingString:code]].countryCode;
    return region.length == 2 && [NSLocale.ISOCountryCodes containsObject:region] ? region.lowercaseString : nil;
}

static BOOL Production(NSString *bundle, NSString *receipt) {
    return [receipt isEqual:@"receipt"] && Matches(bundle, @"[a-zA-Z0-9-]+(?:\\.[a-zA-Z0-9-]+)+") &&
        [bundle.lowercaseString rangeOfString:@"(?:^|[.-])(qa|test|debug|dev|staging|internal|sandbox|beta)(?:[.-]|$)"
                                     options:NSRegularExpressionSearch].location == NSNotFound;
}

// Three base-10 components, padded on the right. No build numbers or prerelease suffixes.
static NSInteger Version(id text) {
    if (!Matches(text, @"[0-9]{1,6}(?:\\.[0-9]{1,6}){0,2}")) return -1;
    NSArray *parts = [text componentsSeparatedByString:@"."];
    NSInteger n = 0;
    for (NSUInteger i = 0; i < 3; i++) n = n * 1000000 + (i < parts.count ? [parts[i] integerValue] : 0);
    return n > 0 ? n : -1;
}

static BOOL Integer(id value) {
    return [value isKindOfClass:NSNumber.class] &&
        CFGetTypeID((__bridge CFTypeRef)value) == CFNumberGetTypeID() &&
        !CFNumberIsFloatType((__bridge CFNumberRef)value);
}

// shortcut: only exact hardware or known Lookup tokens, extend when a model is confirmed.
static BOOL Supported(id devices, NSString *machine) {
    if (![devices isKindOfClass:NSArray.class] || !Matches(machine, @"(?:iPhone|iPad|iPod)[0-9]+,[0-9]+")) return NO;
    NSString *model = @{
        @"iPod9,1":@"iPodTouchSeventhGen",
        @"iPhone8,1":@"iPhone6s", @"iPhone8,2":@"iPhone6sPlus", @"iPhone8,4":@"iPhoneSE",
        @"iPhone9,1":@"iPhone7", @"iPhone9,3":@"iPhone7", @"iPhone9,2":@"iPhone7Plus", @"iPhone9,4":@"iPhone7Plus",
        @"iPhone10,1":@"iPhone8", @"iPhone10,4":@"iPhone8", @"iPhone10,2":@"iPhone8Plus", @"iPhone10,5":@"iPhone8Plus",
        @"iPhone10,3":@"iPhoneX", @"iPhone10,6":@"iPhoneX", @"iPhone11,2":@"iPhoneXS", @"iPhone11,8":@"iPhoneXR",
        @"iPhone11,4":@"iPhoneXSMax", @"iPhone11,6":@"iPhoneXSMax", @"iPhone12,1":@"iPhone11",
        @"iPhone12,3":@"iPhone11Pro", @"iPhone12,5":@"iPhone11ProMax", @"iPhone12,8":@"iPhoneSESecondGen",
        @"iPhone13,1":@"iPhone12Mini", @"iPhone13,2":@"iPhone12", @"iPhone13,3":@"iPhone12Pro", @"iPhone13,4":@"iPhone12ProMax",
        @"iPhone14,4":@"iPhone13Mini", @"iPhone14,5":@"iPhone13", @"iPhone14,2":@"iPhone13Pro", @"iPhone14,3":@"iPhone13ProMax",
        @"iPhone14,6":@"iPhoneSEThirdGen", @"iPhone14,7":@"iPhone14", @"iPhone14,8":@"iPhone14Plus",
        @"iPhone15,2":@"iPhone14Pro", @"iPhone15,3":@"iPhone14ProMax", @"iPhone15,4":@"iPhone15", @"iPhone15,5":@"iPhone15Plus",
        @"iPhone16,1":@"iPhone15Pro", @"iPhone16,2":@"iPhone15ProMax", @"iPhone17,3":@"iPhone16", @"iPhone17,4":@"iPhone16Plus",
        @"iPhone17,1":@"iPhone16Pro", @"iPhone17,2":@"iPhone16ProMax", @"iPhone17,5":@"iPhone16e",
        @"iPhone18,1":@"iPhone17Pro", @"iPhone18,2":@"iPhone17ProMax", @"iPhone18,3":@"iPhone17", @"iPhone18,4":@"iPhoneAir",
        @"iPhone18,5":@"iPhone17e", @"iPhone19,2":@"iPhone18Pro", @"iPhone19,3":@"iPhone18ProMax", @"iPhone19,4":@"iPhoneDuo",
        @"iPad5,1":@"iPadMini4", @"iPad5,2":@"iPadMini4Cellular", @"iPad5,3":@"iPadAir2", @"iPad5,4":@"iPadAir2Cellular",
        @"iPad6,3":@"iPadPro97", @"iPad6,4":@"iPadPro97Cellular", @"iPad6,7":@"iPadPro", @"iPad6,8":@"iPadProCellular",
        @"iPad6,11":@"iPad611", @"iPad6,12":@"iPad612",
        @"iPad7,1":@"iPad71", @"iPad7,2":@"iPad72", @"iPad7,3":@"iPad73", @"iPad7,4":@"iPad74",
        @"iPad7,5":@"iPad75", @"iPad7,6":@"iPad76",
        @"iPad7,11":@"iPadSeventhGen", @"iPad7,12":@"iPadSeventhGenCellular",
        @"iPad8,1":@"iPad812", @"iPad8,2":@"iPad812", @"iPad8,3":@"iPad834", @"iPad8,4":@"iPad834",
        @"iPad8,5":@"iPad856", @"iPad8,6":@"iPad856", @"iPad8,7":@"iPad878", @"iPad8,8":@"iPad878",
        @"iPad8,9":@"iPadProSecondGen", @"iPad8,10":@"iPadProSecondGenCellular",
        @"iPad8,11":@"iPadProFourthGen", @"iPad8,12":@"iPadProFourthGenCellular",
        @"iPad11,1":@"iPadMini5", @"iPad11,2":@"iPadMini5Cellular", @"iPad11,3":@"iPadAir3", @"iPad11,4":@"iPadAir3Cellular",
        @"iPad11,6":@"iPadEighthGen", @"iPad11,7":@"iPadEighthGenCellular",
        @"iPad12,1":@"iPadNinthGen", @"iPad12,2":@"iPadNinthGenCellular",
        @"iPad13,1":@"iPadAir4", @"iPad13,2":@"iPadAir4Cellular", @"iPad13,16":@"iPadAirFifthGen", @"iPad13,17":@"iPadAirFifthGenCellular",
        @"iPad13,4":@"iPadProThirdGen", @"iPad13,5":@"iPadProThirdGen",
        @"iPad13,6":@"iPadProThirdGenCellular", @"iPad13,7":@"iPadProThirdGenCellular",
        @"iPad13,8":@"iPadProFifthGen", @"iPad13,9":@"iPadProFifthGen",
        @"iPad13,10":@"iPadProFifthGenCellular", @"iPad13,11":@"iPadProFifthGenCellular",
        @"iPad13,18":@"iPadTenthGen", @"iPad13,19":@"iPadTenthGenCellular",
        @"iPad14,1":@"iPadMiniSixthGen", @"iPad14,2":@"iPadMiniSixthGenCellular",
        @"iPad14,3":@"iPadPro11FourthGen", @"iPad14,4":@"iPadPro11FourthGenCellular",
        @"iPad14,5":@"iPadProSixthGen", @"iPad14,6":@"iPadProSixthGenCellular",
        @"iPad14,8":@"iPadAir11M2", @"iPad14,9":@"iPadAir11M2Cellular", @"iPad14,10":@"iPadAir13M2", @"iPad14,11":@"iPadAir13M2Cellular",
        @"iPad15,3":@"iPadAir11M3", @"iPad15,4":@"iPadAir11M3Cellular", @"iPad15,5":@"iPadAir13M3", @"iPad15,6":@"iPadAir13M3Cellular",
        @"iPad15,7":@"iPadA16", @"iPad15,8":@"iPadA16Cellular", @"iPad16,1":@"iPadMiniA17Pro", @"iPad16,2":@"iPadMiniA17ProCellular",
        @"iPad16,3":@"iPadPro11M4", @"iPad16,4":@"iPadPro11M4Cellular", @"iPad16,5":@"iPadPro13M4", @"iPad16,6":@"iPadPro13M4Cellular",
        @"iPad16,8":@"iPadAir11M4", @"iPad16,9":@"iPadAir11M4Cellular", @"iPad16,10":@"iPadAir13M4", @"iPad16,11":@"iPadAir13M4Cellular",
        @"iPad17,1":@"iPadPro11M5", @"iPad17,2":@"iPadPro11M5Cellular", @"iPad17,3":@"iPadPro13M5", @"iPad17,4":@"iPadPro13M5Cellular",
        @"iPad19,1":@"iPadMiniA20Pro", @"iPad19,2":@"iPadMiniA20ProCellular"
    }[machine];
    NSString *token = model ? [NSString stringWithFormat:@"%@-%@", model, model] : nil;
    BOOL found = NO;
    for (id device in devices) {
        if (![device isKindOfClass:NSString.class] || ![device length]) return NO;
        if ([device isEqual:machine] || (token && [device caseInsensitiveCompare:token] == NSOrderedSame)) found = YES;
    }
    return found;
}

static NSDictionary *StoreReport(id json, NSString *bundle, NSString *country, NSString *installed, NSString *os, NSString *machine) {
    if (![json isKindOfClass:NSDictionary.class] || !Integer(json[@"resultCount"]) ||
        ![json[@"resultCount"] isEqual:@1] || ![json[@"results"] isKindOfClass:NSArray.class] ||
        [json[@"results"] count] != 1 || !Matches(country, @"[a-z]{2}")) return nil;
    NSDictionary *app = [json[@"results"] firstObject];
    if (![app isKindOfClass:NSDictionary.class] || ![app[@"wrapperType"] isEqual:@"software"] ||
        ![app[@"kind"] isEqual:@"software"] || ![bundle isEqual:app[@"bundleId"]] ||
        !Integer(app[@"trackId"]) || !Matches([app[@"trackId"] stringValue], @"[1-9][0-9]{0,17}") ||
        Version(installed) < 0 || Version(app[@"version"]) < 0 ||
        Version(app[@"minimumOsVersion"]) < 0 || Version(app[@"minimumOsVersion"]) > Version(os) ||
        !Supported(app[@"supportedDevices"], machine)) return nil;

    if (!Matches(app[@"currentVersionReleaseDate"], @"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z") ||
        ![app[@"trackViewUrl"] isKindOfClass:NSString.class]) return nil;
    NSDate *released = [[NSISO8601DateFormatter new] dateFromString:app[@"currentVersionReleaseDate"]];
    if (!released || released.timeIntervalSinceNow > 0) return nil;
    NSString *product = [NSString stringWithFormat:@"id%@", app[@"trackId"]];
    NSURL *url = [NSURL URLWithString:app[@"trackViewUrl"]];
    NSArray *path = url.pathComponents;
    if (![url.scheme isEqual:@"https"] || ![url.host isEqual:@"apps.apple.com"] || url.user || url.password ||
        url.port || url.fragment || (path.count != 4 && path.count != 5) || ![path[1] isEqual:country] ||
        ![path[2] isEqual:@"app"] || ![path.lastObject isEqual:product]) return nil;
    if (Version(app[@"version"]) <= Version(installed)) return @{@"state": @"current"};
    return @{@"state": @"available", @"installedVersionCode": @(Version(installed)),
             @"availableVersionCode": @(Version(app[@"version"])),
             @"storeURL": [NSString stringWithFormat:@"itms-apps://apps.apple.com/%@/app/%@", country, product]};
}

static BOOL Current(NSUInteger requested, NSUInteger latest, NSTimeInterval elapsed, NSString *country, NSString *now) {
    return requested == latest && elapsed >= 0 && elapsed <= 10 && [country isEqual:now];
}

static NSArray *Labels(NSArray *languages) {
    NSDictionary *labels = @{
        @"en": @[@"Update required", @"Update in App Store", @"Check again"],
        @"ko": @[@"업데이트가 필요해요", @"App Store에서 업데이트", @"다시 확인"],
        @"ja": @[@"アップデートが必要です", @"App Storeでアップデート", @"再確認"],
        @"zh-Hant": @[@"需要更新", @"前往 App Store 更新", @"重新檢查"],
        @"es": @[@"Actualización necesaria", @"Actualizar en App Store", @"Volver a comprobar"],
        @"pt-BR": @[@"Atualização necessária", @"Atualizar na App Store", @"Verificar novamente"],
        @"id": @[@"Pembaruan diperlukan", @"Perbarui di App Store", @"Periksa lagi"]
    };
    NSArray *order = @[@"en", @"ko", @"ja", @"zh-Hant", @"es", @"pt-BR", @"id"];
    return labels[[NSBundle preferredLocalizationsFromArray:order forPreferences:languages].firstObject] ?: labels[@"en"];
}

typedef struct {
    BOOL active, held;
    NSUInteger delayMS;
} UpdateSchedule;

static BOOL SetVisibility(UpdateSchedule *state, BOOL active, BOOL held) {
    if (state->active == active && state->held == held) return NO;
    state->active = active;
    state->held = held;
    state->delayMS = 0;
    return YES;
}

// Same-window modal dismissal has no general notification. Only probe while blocked.
static NSUInteger NextDelay(UpdateSchedule *state) {
    if (!state->active || state->held) return 0;
    state->delayMS = state->delayMS ? MIN(state->delayMS * 2, 3200u) : 400;
    return state->delayMS;
}

#if TARGET_OS_IOS && !TARGET_OS_MACCATALYST
#import <UIKit/UIKit.h>
#import <StoreKit/StoreKit.h>
#import <sys/utsname.h>

// Objective-C StoreKit 1 has no Swift Storefront.current. Never become a transaction observer.
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
API_AVAILABLE(ios(13.0))
@interface TorisStoreUpdate : NSObject <NSURLSessionTaskDelegate> {
    UpdateSchedule _schedule;
}
@property(nonatomic, weak) UIApplication *app;
@property(nonatomic, weak) UIWindow *host;
@property(nonatomic, strong) UIWindow *overlay;
@property(nonatomic, weak) UIActivityIndicatorView *spinner;
@property(nonatomic, strong) NSURLSession *session;
@property(nonatomic) NSUInteger generation;
@property(nonatomic, copy) void (^completion)(NSDictionary *);
@end

@implementation TorisStoreUpdate

#if !TORIS_STORE_UPDATE_CLIENT
+ (void)load {
    if (@available(iOS 13.0, *)) {
        NSBundle *bundle = NSBundle.mainBundle;
        if (![bundle.bundleURL.pathExtension isEqual:@"app"] || bundle.infoDictionary[@"NSExtension"] ||
            [bundle URLForResource:@"embedded" withExtension:@"mobileprovision"] ||
            NSClassFromString(@"XCTestCase")) return;
        static TorisStoreUpdate *gate;
        gate = [TorisStoreUpdate new];
        for (NSString *name in @[UIApplicationDidFinishLaunchingNotification, UIApplicationDidBecomeActiveNotification,
                                 UIApplicationWillResignActiveNotification, UISceneWillConnectNotification, UISceneDidActivateNotification,
                                 UISceneWillDeactivateNotification, UISceneDidDisconnectNotification,
                                 UIApplicationDidEnterBackgroundNotification, UISceneDidEnterBackgroundNotification,
                                 @"TorisStoreUpdateHold"]) {
            [NSNotificationCenter.defaultCenter addObserver:gate selector:@selector(changed:) name:name object:nil];
        }
    }
}
#endif

- (void)clear {
    if (self.completion) {
        self.completion(nil);
        self.completion = nil;
    }
    BOOL restore = self.overlay.isKeyWindow;
    self.overlay.hidden = YES;
    self.overlay = nil;
    if (restore && !self.host.hidden) [self.host makeKeyWindow];
    self.host = nil;
}

- (void)reschedule {
    NSUInteger generation = ++self.generation;
    [self.session invalidateAndCancel];
    self.session = nil;
    [self clear];
    NSUInteger delay = NextDelay(&_schedule);
    if (!delay) return; // Manual clients never activate the schedule.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, delay * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        if (generation == self.generation) [self check];
    });
}

- (void)changed:(NSNotification *)note {
    if (!NSThread.isMainThread) {
        dispatch_async(dispatch_get_main_queue(), ^{ [self changed:note]; });
        return;
    }
    if ([note.object isKindOfClass:UIApplication.class]) self.app = note.object;
    if ([note.name isEqual:UIApplicationDidFinishLaunchingNotification]) return;
    BOOL active = _schedule.active, held = _schedule.held;
    if ([note.name isEqual:@"TorisStoreUpdateHold"]) {
        held = [note.object boolValue];
    } else if ([note.name isEqual:UISceneDidDisconnectNotification]) {
        NSMutableSet<UIScene *> *scenes = self.app.connectedScenes.mutableCopy;
        [scenes removeObject:note.object];
        active = scenes.count == 1 && scenes.anyObject.activationState == UISceneActivationStateForegroundActive;
    } else {
        active = self.app.connectedScenes.count <= 1 &&
            ([note.name isEqual:UIApplicationDidBecomeActiveNotification] ||
             [note.name isEqual:UISceneDidActivateNotification]);
    }
    if (SetVisibility(&_schedule, active, held)) [self reschedule];
}

// Legacy single-window games and scene-based hosts both keep ownership of their original root.
- (UIWindow *)activeWindow {
    if (!self.app || self.app.applicationState != UIApplicationStateActive) return nil;
    NSSet *scenes = self.app.connectedScenes;
    if (scenes.count > 1) return nil;
    UIWindowScene *scene = scenes.anyObject;
    if (scene && (![scene isKindOfClass:UIWindowScene.class] || scene.activationState != UISceneActivationStateForegroundActive)) return nil;
    for (UIWindow *window in (scene ? scene.windows : self.app.windows)) {
        if (!window.isKeyWindow) continue;
        UIWindow *host = window == self.overlay ? self.host : window;
        UIViewController *root = host.rootViewController;
        if (host.hidden || host.windowLevel != UIWindowLevelNormal || host.windowScene != scene ||
            !root.viewIfLoaded.window || root.presentedViewController || root.transitionCoordinator) return nil;
        return host;
    }
    return nil;
}

- (NSString *)readyCountryForWindow:(UIWindow *)window {
    if (!window || window != [self activeWindow] || SKPaymentQueue.defaultQueue.transactions.count) {
        [self reschedule];
        return nil;
    }
    NSString *country = Country(SKPaymentQueue.defaultQueue.storefront.countryCode);
    if (!country) [self clear];
    return country;
}
#pragma clang diagnostic pop

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
 willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
 completionHandler:(void (^)(NSURLRequest *))completionHandler {
    completionHandler(nil);
}

- (void)check {
    if (self.session) return;
    NSBundle *bundle = NSBundle.mainBundle;
    NSString *identifier = bundle.bundleIdentifier;
    NSString *installed = bundle.infoDictionary[@"CFBundleShortVersionString"];
    if (Version(installed) < 0 ||
        !Production(identifier, bundle.appStoreReceiptURL.lastPathComponent)) {
        [self clear];
        return;
    }
    if (@available(iOS 14.0, *)) {
        if (NSProcessInfo.processInfo.isiOSAppOnMac) {
            [self clear];
            return; // iOS lookup cannot prove Mac availability.
        }
    }
    UIWindow *window = self.overlay ? self.host : [self activeWindow];
    NSString *country = [self readyCountryForWindow:window];
    if (!country) return;
    struct utsname info;
    if (uname(&info) != 0) {
        [self clear];
        return;
    }
    NSString *machine = [NSString stringWithUTF8String:info.machine];
    NSString *os = UIDevice.currentDevice.systemVersion;
    NSURL *lookup = [NSURL URLWithString:[NSString stringWithFormat:
        @"https://itunes.apple.com/lookup?bundleId=%@&country=%@", identifier, country]];
    NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    config.URLCache = nil;
    config.HTTPCookieStorage = nil;
    config.URLCredentialStorage = nil;
    config.HTTPAdditionalHeaders = @{@"Cache-Control": @"no-cache"};
    config.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
    config.timeoutIntervalForRequest = 5;
    config.timeoutIntervalForResource = 8;
    self.session = [NSURLSession sessionWithConfiguration:config delegate:self delegateQueue:NSOperationQueue.mainQueue];
    NSUInteger generation = ++self.generation;
    NSDate *start = NSDate.date;
    __weak UIWindow *source = window;
    [[self.session dataTaskWithURL:lookup completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        if (generation != self.generation || !self.session) return;
        [self.session finishTasksAndInvalidate];
        self.session = nil;
        id json = nil;
        if (!error && [response isKindOfClass:NSHTTPURLResponse.class] && [(NSHTTPURLResponse *)response statusCode] == 200 &&
            [lookup isEqual:response.URL] && data.length && data.length <= 512 * 1024) {
            json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        }
        NSDictionary *report = StoreReport(json, identifier, country, installed, os, machine);
        if (!report) {
            [self clear];
            return;
        }
        NSString *now = [self readyCountryForWindow:source];
        if (!now) return;
        if (!Current(generation, self.generation, -start.timeIntervalSinceNow, country, now)) {
            [self clear];
            return;
        }
        if (self.completion) {
            self.completion(report);
            self.completion = nil;
        } else if (report[@"storeURL"]) {
            [self show:[NSURL URLWithString:report[@"storeURL"]] inWindow:source country:country];
        } else {
            [self clear];
        }
    }] resume];
}

- (void)show:(NSURL *)url inWindow:(UIWindow *)window country:(NSString *)country {
    if (!self.overlay) {
        self.host = window;
        self.overlay = window.windowScene ? [[UIWindow alloc] initWithWindowScene:window.windowScene] :
                                           [[UIWindow alloc] initWithFrame:window.bounds];
        self.overlay.rootViewController = [UIViewController new];
        self.overlay.windowLevel = UIWindowLevelNormal + 1;
        self.overlay.rootViewController.view.backgroundColor = [UIColor.blackColor colorWithAlphaComponent:0.25];
        self.overlay.rootViewController.view.accessibilityViewIsModal = YES;
        UIView *view = self.overlay.rootViewController.view;
        UIActivityIndicatorView *spinner = [[UIActivityIndicatorView alloc] initWithActivityIndicatorStyle:UIActivityIndicatorViewStyleLarge];
        spinner.center = CGPointMake(CGRectGetMidX(view.bounds), CGRectGetMidY(view.bounds));
        spinner.autoresizingMask = UIViewAutoresizingFlexibleLeftMargin | UIViewAutoresizingFlexibleRightMargin |
                                   UIViewAutoresizingFlexibleTopMargin | UIViewAutoresizingFlexibleBottomMargin;
        [view addSubview:spinner];
        self.spinner = spinner;
        [self.overlay makeKeyAndVisible];
    }
    UIViewController *root = self.overlay.rootViewController;
    if (root.presentedViewController || !root.view.window) {
        [self clear];
        return;
    }
    NSArray *text = Labels(NSLocale.preferredLanguages);
    [self.spinner stopAnimating];
    NSDate *shown = NSDate.date;
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:text[0] message:nil preferredStyle:UIAlertControllerStyleAlert];
    alert.modalInPresentation = YES;
    NSUInteger generation = self.generation;
    for (NSUInteger index = 1; index <= 2; index++) {
        [alert addAction:[UIAlertAction actionWithTitle:text[index] style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
            if (self.generation != generation) return;
            NSString *now = [self readyCountryForWindow:self.host];
            if (!now) return;
            if (![country isEqual:now]) {
                [self clear];
                return;
            }
            NSUInteger attempt = ++self.generation;
            [self.spinner startAnimating];
            if (index == 1 && -shown.timeIntervalSinceNow <= 60) {
                [self.app openURL:url options:@{} completionHandler:^(BOOL success) {
                    if (!success && self.generation == attempt) {
                        ++self.generation;
                        [self clear];
                    }
                }];
            }
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 600 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
                if (self.generation == attempt) [self check];
            });
        }]];
    }
    alert.preferredAction = alert.actions.firstObject;
    [root presentViewController:alert animated:NO completion:nil];
    dispatch_async(dispatch_get_main_queue(), ^{
        if (self.generation == generation && root.presentedViewController != alert) [self clear];
    });
}
@end
#endif
#endif

#if TORIS_STORE_UPDATE_CLIENT
// A host with its own checkout-aware router owns presentation on both platforms.
void TorisCheckStoreUpdate(void (^completion)(NSDictionary *)) {
#if TARGET_OS_IOS && !TARGET_OS_MACCATALYST && !TARGET_OS_SIMULATOR && !DEBUG && !QA && !TORIS_QA && !TORIS_DISABLE_STORE_UPDATE
    if (@available(iOS 13.0, *)) {
        NSBundle *bundle = NSBundle.mainBundle;
        if ([bundle.bundleURL.pathExtension isEqual:@"app"] && !bundle.infoDictionary[@"NSExtension"] &&
            ![bundle URLForResource:@"embedded" withExtension:@"mobileprovision"] && !NSClassFromString(@"XCTestCase")) {
            TorisStoreUpdate *client = [TorisStoreUpdate new];
            client.app = UIApplication.sharedApplication;
            client.completion = completion;
            [client check];
            return;
        }
    }
#endif
    completion(nil);
}
#endif
