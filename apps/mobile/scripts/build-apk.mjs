// Builds the signed release APK. Needs JAVA_HOME (17), ANDROID_HOME and a private signing key.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// The native build tools fail on spaces, and on Windows' 260-character path limit.
if (app.includes(" ") || (process.platform === "win32" && app.length > 40))
  throw new Error(`Build from a clone at a short path without spaces, such as C:\\s (now: ${app})`);
for (const name of ["JAVA_HOME", "ANDROID_HOME"])
  if (!process.env[name]) throw new Error(`Set ${name} first`);

const keys = process.env.SPLINZU_KEYS ?? path.join(homedir(), ".splinzu");
const keystore = path.join(keys, "release.jks");
if (!existsSync(keystore)) throw new Error(`Signing key not found: ${keystore}`);
const signing = Object.fromEntries(
  readFileSync(path.join(keys, "signing.properties"), "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
);

function run(command, cwd) {
  const { status } = spawnSync(command, {
    cwd,
    stdio: "inherit",
    shell: true,
    env: {
      ...process.env,
      CI: "1",
      NODE_ENV: "production",
      CMAKE_BUILD_PARALLEL_LEVEL: "2",
      // As environment, not arguments, so the password never shows in a process list.
      "ORG_GRADLE_PROJECT_android.injected.signing.store.file": keystore,
      "ORG_GRADLE_PROJECT_android.injected.signing.store.password": signing.storePassword,
      "ORG_GRADLE_PROJECT_android.injected.signing.key.alias": signing.keyAlias,
      "ORG_GRADLE_PROJECT_android.injected.signing.key.password": signing.storePassword,
    },
  });
  if (status !== 0) process.exit(status ?? 1);
}

const abis = process.env.ABIS ?? "arm64-v8a,armeabi-v7a";
const android = path.join(app, "android");
run("pnpm --filter @bill-splitter/core build", app);
run("pnpm exec expo prebuild --platform android --no-install", app);
// Makes CMake shorten object names that would pass Windows' 260-character path limit.
const appGradle = path.join(android, "app/build.gradle");
const config = readFileSync(appGradle, "utf8");
if (!config.includes("CMAKE_OBJECT_PATH_MAX")) {
  const patched = config.replace(
    /defaultConfig \{/,
    '$& externalNativeBuild { cmake { arguments "-DCMAKE_OBJECT_PATH_MAX=245" } }',
  );
  if (patched === config) throw new Error(`No defaultConfig in ${appGradle}`);
  writeFileSync(appGradle, patched);
}
const gradle = process.platform === "win32" ? ".\\gradlew.bat" : "./gradlew";
// The last three compress the native code and JavaScript and drop unused resources: the APK is shared as a file, so download size matters most.
run(
  `${gradle} assembleRelease --no-daemon --max-workers=2 -PreactNativeArchitectures=${abis} -Pexpo.useLegacyPackaging=true -Pandroid.enableBundleCompression=true -Pandroid.enableShrinkResourcesInReleaseBuilds=true`,
  android,
);
const { version } = JSON.parse(readFileSync(path.join(app, "app.json"), "utf8")).expo;
const apk = path.join(
  app,
  `splinzu-${version}${process.env.ABIS ? `-${abis.replaceAll(",", "-")}` : ""}.apk`,
);
copyFileSync(path.join(android, "app/build/outputs/apk/release/app-release.apk"), apk);
process.stdout.write(`\nAPK: ${apk}\n`);
