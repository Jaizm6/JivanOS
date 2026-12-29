import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const APP_ID = 'com.jaiz.jivanos';
export const KOTLIN_VERSION = '1.9.24';
export const REQUIRED_MIN_SDK = 26;

const DROPBOX_AUTH_SCHEME = 'db-7vi2yjqec4ezw1q';

const REQUIRED_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.USE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.USE_FULL_SCREEN_INTENT',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
];

const REQUIRED_APP_DEPENDENCIES = [
  `implementation "org.jetbrains.kotlin:kotlin-stdlib:${KOTLIN_VERSION}"`,
  'implementation "com.dropbox.core:dropbox-android-sdk:7.0.0"',
  'implementation "androidx.work:work-runtime:2.9.1"',
  'implementation "androidx.security:security-crypto:1.1.0-alpha06"',
  'implementation "com.google.android.gms:play-services-auth:21.2.0"',
];

const REQUIRED_PLUGIN_CLASSES = [
  'JivanGoogleDrivePlugin.class',
  'JivanDropboxPlugin.class',
  'JivanSystemNotificationsPlugin.class',
];

function requireAnchor(content, pattern, label, fileLabel) {
  const matched = typeof pattern === 'string' ? content.includes(pattern) : pattern.test(content);
  if (!matched) {
    throw new Error(`Missing required anchor "${label}" in ${fileLabel}`);
  }
}

export function patchAndroidManifest(content) {
  requireAnchor(content, '<application', '<application', 'AndroidManifest.xml');
  requireAnchor(
    content,
    /android:allowBackup="(true|false)"/,
    'android:allowBackup',
    'AndroidManifest.xml'
  );
  requireAnchor(content, '    </application>', '    </application>', 'AndroidManifest.xml');
  requireAnchor(content, '</manifest>', '</manifest>', 'AndroidManifest.xml');

  let out = content;

  // Disable Android auto-backup for privacy-first local storage
  out = out.replace(/android:allowBackup="(true|false)"/, 'android:allowBackup="false"');

  if (/android:fullBackupContent="(true|false)"/.test(out)) {
    out = out.replace(/android:fullBackupContent="(true|false)"/, 'android:fullBackupContent="false"');
  } else {
    out = out.replace(
      'android:allowBackup="false"',
      'android:allowBackup="false"\n        android:fullBackupContent="false"'
    );
  }

  // Register Dropbox OAuth AuthActivity (explicit exported="true" for external redirect)
  const dropboxActivityBlock = `        <activity
            android:name="com.dropbox.core.android.AuthActivity"
            android:configChanges="orientation|keyboard"
            android:exported="true"
            android:launchMode="singleTask">
            <intent-filter>
                <data android:scheme="${DROPBOX_AUTH_SCHEME}" />
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.BROWSABLE" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>
        </activity>`;

  if (!out.includes('android:name="com.dropbox.core.android.AuthActivity"')) {
    out = out.replace('    </application>', `${dropboxActivityBlock}\n    </application>`);
  }

  // Register internal notification receiver (exported="false")
  const notifReceiverBlock = `        <receiver
            android:name="${APP_ID}.JivanNotificationReceiver"
            android:enabled="true"
            android:exported="false">
            <intent-filter>
                <action android:name="${APP_ID}.ACTION_TRIGGER_REMINDER" />
                <action android:name="${APP_ID}.ACTION_PERFORM_REMINDER_CTA" />
                <action android:name="${APP_ID}.ACTION_CHECKLIST_ACTION" />
            </intent-filter>
        </receiver>`;

  if (!out.includes(`android:name="${APP_ID}.JivanNotificationReceiver"`)) {
    out = out.replace('    </application>', `${notifReceiverBlock}\n    </application>`);
  }

  // Register boot/package/time receiver (exported="true" for system broadcasts)
  const bootReceiverBlock = `        <receiver
            android:name="${APP_ID}.JivanReminderBootReceiver"
            android:enabled="true"
            android:directBootAware="true"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
                <action android:name="android.intent.action.TIME_SET" />
                <action android:name="android.intent.action.TIMEZONE_CHANGED" />
            </intent-filter>
        </receiver>`;

  if (!out.includes(`android:name="${APP_ID}.JivanReminderBootReceiver"`)) {
    out = out.replace('    </application>', `${bootReceiverBlock}\n    </application>`);
  }

  // Ensure every required permission is present exactly once
  const existingPerms = new Set(
    Array.from(out.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g), (m) => m[1])
  );
  const missingPermLines = REQUIRED_PERMISSIONS.filter((p) => !existingPerms.has(p)).map(
    (p) => `    <uses-permission android:name="${p}" />`
  );
  if (missingPermLines.length > 0) {
    out = out.replace('</manifest>', `${missingPermLines.join('\n')}\n</manifest>`);
  }

  return out;
}

export function patchRootBuildGradle(content) {
  requireAnchor(
    content,
    /classpath\s+['"]com\.android\.tools\.build:gradle:[^'"]+['"]/,
    'com.android.tools.build:gradle classpath',
    'build.gradle'
  );

  if (content.includes('org.jetbrains.kotlin:kotlin-gradle-plugin')) {
    return content;
  }

  return content.replace(
    /(classpath\s+['"]com\.android\.tools\.build:gradle:[^'"]+['"])/,
    `$1\n        classpath "org.jetbrains.kotlin:kotlin-gradle-plugin:${KOTLIN_VERSION}"`
  );
}

export function patchAppBuildGradle(content) {
  requireAnchor(content, "apply plugin: 'com.android.application'", "apply plugin: 'com.android.application'", 'app/build.gradle');
  requireAnchor(content, /namespace\s+["'][^"']+["']/, 'namespace', 'app/build.gradle');
  requireAnchor(content, /applicationId\s+["'][^"']+["']/, 'applicationId', 'app/build.gradle');
  requireAnchor(content, 'buildTypes {', 'buildTypes {', 'app/build.gradle');
  requireAnchor(content, 'dependencies {', 'dependencies {', 'app/build.gradle');

  let out = content;

  out = out.replace(/namespace\s+["'][^"']+["']/, `namespace "${APP_ID}"`);
  out = out.replace(/applicationId\s+["'][^"']+["']/, `applicationId "${APP_ID}"`);

  if (!out.includes("apply plugin: 'kotlin-android'")) {
    out = out.replace(
      "apply plugin: 'com.android.application'",
      "apply plugin: 'com.android.application'\napply plugin: 'kotlin-android'"
    );
  }

  const jvmAndChecksBlock = `    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    testOptions {
        unitTests.returnDefaultValues = true
    }
    lintOptions {
        abortOnError true
        warningsAsErrors false
        lintConfig file("lint.xml")
    }
`;

  if (!out.includes('unitTests.returnDefaultValues = true')) {
    out = out.replace('    buildTypes {', `${jvmAndChecksBlock}    buildTypes {`);
  }

  const missingDeps = REQUIRED_APP_DEPENDENCIES.filter((dep) => {
    const coord = dep.match(/"([^"]+:[^"]+):/)?.[1];
    return coord ? !out.includes(coord) : !out.includes(dep);
  });

  if (missingDeps.length > 0) {
    const depBlock = missingDeps.map((d) => `    ${d}`).join('\n');
    out = out.replace('dependencies {', `dependencies {\n${depBlock}`);
  }

  return out;
}

export function patchVariablesGradle(content) {
  requireAnchor(content, /minSdkVersion\s*=\s*\d+/, 'minSdkVersion', 'variables.gradle');
  return content.replace(/minSdkVersion\s*=\s*\d+/, `minSdkVersion = ${REQUIRED_MIN_SDK}`);
}

export function patchGradleProperties(content) {
  requireAnchor(content, 'android.useAndroidX=true', 'android.useAndroidX=true', 'gradle.properties');

  if (content.includes('android.jetifier.ignorelist=')) {
    return content;
  }

  const suffix = content.endsWith('\n') ? '' : '\n';
  return `${content}${suffix}android.jetifier.ignorelist=jackson-core,fastdoubleparser\n`;
}

export function patchMainActivity(content) {
  requireAnchor(content, /package\s+[a-zA-Z0-9_.]+;/, 'package declaration', 'MainActivity.java');
  requireAnchor(content, 'extends BridgeActivity', 'extends BridgeActivity', 'MainActivity.java');

  let out = content.replace(/package\s+[a-zA-Z0-9_.]+;/, `package ${APP_ID};`);

  if (!out.includes('import android.os.Bundle;')) {
    out = out.replace(
      'import com.getcapacitor.BridgeActivity;',
      'import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;'
    );
  }

  const registerLines = REQUIRED_PLUGIN_CLASSES.map((cls) => `        registerPlugin(${cls});`).join('\n');
  const onCreateMethod = `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
${registerLines}
        super.onCreate(savedInstanceState);
    }
}`;

  if (out.includes('super.onCreate(savedInstanceState);')) {
    // Idempotent check: ensure all plugins are registered strictly before super.onCreate
    const superIdx = out.indexOf('super.onCreate(savedInstanceState);');
    const allRegisteredBefore = REQUIRED_PLUGIN_CLASSES.every((cls) => {
      const idx = out.indexOf(`registerPlugin(${cls});`);
      return idx !== -1 && idx < superIdx;
    });
    if (allRegisteredBefore) {
      return out;
    }
    const missingRegs = REQUIRED_PLUGIN_CLASSES.filter((cls) => !out.includes(`registerPlugin(${cls});`)).map(
      (cls) => `        registerPlugin(${cls});`
    );
    if (missingRegs.length > 0) {
      out = out.replace(
        'super.onCreate(savedInstanceState);',
        `${missingRegs.join('\n')}\n        super.onCreate(savedInstanceState);`
      );
    }
    return out;
  }

  if (/public class MainActivity extends BridgeActivity\s*\{\s*\}/.test(out)) {
    return out.replace(/public class MainActivity extends BridgeActivity\s*\{\s*\}/, onCreateMethod);
  }

  throw new Error('Missing required anchor "MainActivity class body" in MainActivity.java');
}

function copyDirectoryRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function patchFile(filePath, patcher) {
  const original = fs.readFileSync(filePath, 'utf8');
  const next = patcher(original);
  fs.writeFileSync(filePath, next, 'utf8');
}

export function runAssemble({ skipBuild = false, cwd = process.cwd() } = {}) {
  const androidDir = path.join(cwd, 'android');
  const overlayDir = path.join(cwd, 'native', 'android-overlay');

  if (!fs.existsSync(overlayDir)) {
    throw new Error(`Native overlay directory missing: ${overlayDir}`);
  }

  // (a) Remove any previously generated android/ project
  if (fs.existsSync(androidDir)) {
    fs.rmSync(androidDir, { recursive: true, force: true });
  }

  // (b) Build web bundle unless --skip-build was passed
  if (!skipBuild) {
    execFileSync('npm', ['run', 'build'], { cwd, stdio: 'inherit' });
  }

  // (c) Generate Capacitor Android project and sync dist/
  execFileSync('npx', ['cap', 'add', 'android'], { cwd, stdio: 'inherit' });
  execFileSync('npx', ['cap', 'sync', 'android'], { cwd, stdio: 'inherit' });

  // (d) Copy committed native/android-overlay over generated android/
  copyDirectoryRecursive(overlayDir, androidDir);

  // (e) Apply exact anchored text patches
  patchFile(path.join(androidDir, 'app/src/main/AndroidManifest.xml'), patchAndroidManifest);
  patchFile(path.join(androidDir, 'build.gradle'), patchRootBuildGradle);
  patchFile(path.join(androidDir, 'app/build.gradle'), patchAppBuildGradle);
  patchFile(path.join(androidDir, 'variables.gradle'), patchVariablesGradle);
  patchFile(path.join(androidDir, 'gradle.properties'), patchGradleProperties);

  const legacyMainActivity = path.join(
    androidDir,
    'app/src/main/java/com/getcapacitor/myapp/MainActivity.java'
  );
  const targetMainActivityDir = path.join(
    androidDir,
    'app/src/main/java',
    ...APP_ID.split('.')
  );
  const targetMainActivity = path.join(targetMainActivityDir, 'MainActivity.java');

  const sourceMainActivity = fs.existsSync(targetMainActivity)
    ? targetMainActivity
    : legacyMainActivity;
  const patchedMain = patchMainActivity(fs.readFileSync(sourceMainActivity, 'utf8'));
  fs.mkdirSync(targetMainActivityDir, { recursive: true });
  fs.writeFileSync(targetMainActivity, patchedMain, 'utf8');
  if (sourceMainActivity === legacyMainActivity && fs.existsSync(legacyMainActivity)) {
    fs.rmSync(legacyMainActivity, { force: true });
    const legacyDir = path.dirname(legacyMainActivity);
    if (fs.existsSync(legacyDir) && fs.readdirSync(legacyDir).length === 0) {
      fs.rmdirSync(legacyDir);
      const legacyParent = path.dirname(legacyDir);
      if (fs.existsSync(legacyParent) && fs.readdirSync(legacyParent).length === 0) {
        fs.rmdirSync(legacyParent);
      }
    }
  }

  // (f) Print deterministic summary
  console.log('[assemble] Android project assembled successfully.');
  console.log(`  appId:          ${APP_ID}`);
  console.log(`  kotlinVersion:  ${KOTLIN_VERSION}`);
  console.log(`  minSdkVersion:  ${REQUIRED_MIN_SDK}`);
  console.log(`  overlaySource:  native/android-overlay`);
  console.log(`  outputDir:      android/`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const skipBuild = process.argv.includes('--skip-build');
  runAssemble({ skipBuild });
}
