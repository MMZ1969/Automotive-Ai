import withFixGoogleMapsPod from "./plugins/withFixGoogleMapsPod.js";
import withOptionalPortrait from "./plugins/withOptionalPortrait.js";

// Sign in with Google (1.0.33). OAuth client IDs are public (they ship inside
// every app), so they live here, not in .env. Leave "" to hide the Google
// button. The iOS URL scheme is the iOS client ID reversed.
const GOOGLE_WEB_CLIENT_ID = "511012609862-mqcago0bj85g7tejpbeom00b6fldhl4c.apps.googleusercontent.com";  // Google Cloud → Credentials → OAuth client "Web application"
const GOOGLE_IOS_CLIENT_ID = "511012609862-rvd92me6kb30cu7dojvmo68r508og431.apps.googleusercontent.com";  // Google Cloud → Credentials → OAuth client "iOS" (bundle app.automotiveai)
const googleIosUrlScheme = GOOGLE_IOS_CLIENT_ID
  ? "com.googleusercontent.apps." + GOOGLE_IOS_CLIENT_ID.replace(".apps.googleusercontent.com", "")
  : null;

export default {
  expo: {
    name: "AutoAI",
    slug: "frontend50",
    version: "1.0.32",
    orientation: "portrait",
    icon: "./assets/autoai_icon_1024_tm.png",
    userInterfaceStyle: "light",
    newArchEnabled: true,
    ios: {
      supportsTablet: true,
      bundleIdentifier: "app.automotiveai",
      // Sign in with Apple capability (EAS syncs it to the App ID on build).
      usesAppleSignIn: true,
      buildNumber: "43",
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        NSAppTransportSecurity: { NSAllowsArbitraryLoads: true },
        NSSpeechRecognitionUsageDescription: "AutoAI uses speech recognition to let you describe car problems hands-free.",
        NSMicrophoneUsageDescription: "AutoAI uses your microphone to listen for car problem descriptions.",
        NSPhotoLibraryUsageDescription: "AutoAI uses your photo library so you can upload photos of your vehicle or car problems to share with the community in posts and to set your profile photo.",
        NSCameraUsageDescription: "AutoAI uses your camera so you can take photos of parts you want to list for sale.",
        NSLocationWhenInUseUsageDescription: "AutoAI uses your location to show mechanics near you.",
      },
      config: {
        googleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY,
      },
    },
    android: {
      adaptiveIcon: {
        foregroundImage: "./assets/autoai_icon_1024_tm.png",
        backgroundColor: "#050509",
      },
      package: "app.automotiveai",
      versionCode: 34,
      // Required for push on Android: expo-notifications gets the device token
      // through FCM, which needs this file (Firebase app "AutoAI Android").
      googleServicesFile: "./google-services.json",
      permissions: [
        "android.permission.RECORD_AUDIO",
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.ACCESS_COARSE_LOCATION",
      ],
      config: {
        googleMaps: {
          apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY,
        },
      },
      intentFilters: [
        {
          action: "VIEW",
          autoVerify: true,
          data: [{ scheme: "automotiveai" }],
          category: ["BROWSABLE", "DEFAULT"],
        },
      ],
    },
    web: { favicon: "./assets/favicon.png" },
    plugins: [
      "expo-font",
      "expo-router",
      "expo-speech-recognition",
      "expo-notifications",
      "expo-status-bar",
      "expo-video",
      "@react-native-community/datetimepicker",
      [
        "expo-location",
        {
          locationWhenInUsePermission: "AutoAI uses your location to show mechanics near you.",
        },
      ],
      withFixGoogleMapsPod,
      "expo-apple-authentication",
      ...(googleIosUrlScheme ? [["@react-native-google-signin/google-signin", { iosUrlScheme: googleIosUrlScheme }]] : []),
      // Play: portrait lock made android.hardware.screen.portrait required (1.0.30 warning).
      withOptionalPortrait,
      // Play Console: "DEX code optimization below threshold" (fix by Feb 2027).
      // Turns on R8 minify/obfuscation + resource shrinking for Android release builds.
      [
        "expo-build-properties",
        {
          android: {
            enableMinifyInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
          },
        },
      ],
    ],
    scheme: "automotiveai",
    extra: {
      router: {},
      googleWebClientId: GOOGLE_WEB_CLIENT_ID || undefined,
      googleIosClientId: GOOGLE_IOS_CLIENT_ID || undefined,
      eas: {
        projectId: "6f942beb-c59e-4d1a-b4b0-8317a2566f21",
      },
    },
    owner: "m2so",
  },
};
