process.env.NATIVE_DIRECT_MPV_SMOKE = "1";
process.env.NATIVE_DIRECT_PREVIEW_TEST = "1";
process.env.NATIVE_DIRECT_NEAREST_PREVIEW_TEST = "1";
process.env.NATIVE_DIRECT_MPV_SEEK_TARGETS = process.env.NATIVE_DIRECT_MPV_SEEK_TARGETS || "0,10,180,600";
process.env.NATIVE_DIRECT_MAX_SEEK_SECONDS = process.env.NATIVE_DIRECT_MAX_SEEK_SECONDS || "20";

await import("./test-native-direct.mjs");
