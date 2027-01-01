const fse = require('fs-extra');
const path = require('path');
const util = require('util');
const exec = util.promisify(require('child_process').exec);
const { getRecentCommits } = require('./scripts/recent-commits.cjs');

const ROOT_DIR = './src';
// The game log's catalogues live beside its formatter in @autotrice/data.
const SHARED_I18N_DIR = '../datatrice/src/common/gameLog';
const PUBLIC_DIR = './public';

const i18nDefaultFile = `${ROOT_DIR}/i18n-default.json`;
const versionFile = `${PUBLIC_DIR}/version.txt`;
const buildInfoFile = `${PUBLIC_DIR}/version.json`;
const semverScript = path.join(__dirname, '../../scripts/release/semver.mjs');

const i18nFileRegex = /\.i18n\.json$/;

const i18nOnly = process.argv.indexOf('-i18nOnly') > -1;

(async () => {
  if (i18nOnly) {
    await createI18NDefault();
    return;
  }

  await createVersionFile();
  await createI18NDefault();
})();

// Vite copies public/ verbatim into build/, so this lands at build/version.txt
// and is served at /version.txt in both dev and production.
//
// version.json carries the app version next to the commit (#552): { commit, version, channel, codename }.
// version is the semantic version, a pre-release (X.Y.Z-beta.N, X.Y.Z-dev.N) between prod releases, or null where
// none applies (local builds, branch previews). The release workflow passes it in AUTOTRICE_VERSION; Cloudflare
// Pages builds of develop and main compute it from git. Deploying to prod rewrites it to X.Y.Z with the codename.
// recentCommits (#650) lists the build's last commits ({ sha, date, subject }, newest first; date is ISO 8601) so the client can show
// what changed; it is empty without git metadata and short in a shallow clone.
async function createVersionFile() {
  try {
    const commit = await getCommitHash();
    await fse.outputFile(versionFile, `${commit}\n`);
    await fse.outputFile(buildInfoFile, `${JSON.stringify({
      commit,
      ...(await getAppVersion()),
      codename: null,
      recentCommits: await getRecentCommits({ cwd: __dirname }),
    }, null, 2)}\n`);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  }
}

async function createI18NDefault() {
  try {
    const files = [...getAllFiles(SHARED_I18N_DIR, i18nFileRegex), ...getAllFiles(ROOT_DIR, i18nFileRegex)]
      .sort((a, b) => comparePosixPaths(toPosixRelative(a), toPosixRelative(b)));
    const allJson = await Promise.all(files.map(file => fse.readJson(file)));

    const rollup = allJson.reduce((acc, json) => {
      const newKeys = Object.keys(json);

      newKeys.forEach(key => {
        if (acc[key]) {
          throw new Error(`i18n key collision: ${key}\n${JSON.stringify(json)}`);
        }

        acc[key] = json[key];
      });

      return acc;
    }, {});

    fse.outputFile(i18nDefaultFile, JSON.stringify(rollup, null, 2));
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  }
}

const PAGES_BRANCH_CHANNELS = { develop: 'dev', main: 'beta' };

async function getAppVersion() {
  const given = process.env.AUTOTRICE_VERSION?.trim();
  if (given) {
    const channel = process.env.AUTOTRICE_CHANNEL?.trim() || /-(beta|dev)\.\d+$/.exec(given)?.[1] || 'prod';
    return { version: given, channel };
  }
  const channel = PAGES_BRANCH_CHANNELS[process.env.CF_PAGES_BRANCH ?? ''];
  if (!channel) {
    return { version: null, channel: null };
  }
  try {
    // A shallow clone has neither the prod tags nor the commits since them: better no version than a wrong one.
    if ((await exec('git rev-parse --is-shallow-repository')).stdout.trim() === 'true') {
      console.warn('prebuild: shallow clone, building without an app version');
      return { version: null, channel };
    }
    const { stdout } = await exec(`node "${semverScript}" version --channel ${channel} --json`);
    const { version, tag } = JSON.parse(stdout);
    return { version: tag ? version : null, channel };
  } catch (e) {
    console.warn(`prebuild: could not compute the app version: ${e.message}`);
    return { version: null, channel };
  }
}

async function getCommitHash() {
  return (await exec('git rev-parse HEAD')).stdout.trim();
}

function toPosixRelative(file) {
  return path.relative(__dirname, file).split(path.sep).join('/');
}

function comparePosixPaths(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function getAllFiles(dirPath, regex = /./, allFiles = []) {
  return fse.readdirSync(dirPath).reduce((files, file) => {
    const filePath = dirPath + "/" + file;

    if (fse.statSync(filePath).isDirectory()) {
      files.concat(getAllFiles(filePath, regex, files));
    } else if (regex.test(file)) {
      files.push(path.join(__dirname, filePath));
    }

    return files;
  }, allFiles);
}
