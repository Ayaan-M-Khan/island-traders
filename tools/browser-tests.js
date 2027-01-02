/* browser-tests.js: runs the browser tests one suite after the other, and counts honestly. A test that is skipped
 * is not a test that has passed, so it makes the run fail. The one exception is what an engine cannot do at all
 * (see tests/browser/engines.js): that is listed by name as not run, with the reason.
 *
 *   node tools/browser-tests.js                      all suites in Chromium
 *   node tools/browser-tests.js flows screen         only these
 *   BROWSER=firefox node tools/browser-tests.js      or webkit
 *
 * It needs Playwright and, for play from browser to browser, a meeting point:
 *   npm install --no-save playwright@1.63.0 peer@1.0.2  &&  npx playwright install
 * Reports, and pictures of what went wrong, go to reports/.
 */
'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'reports'), engine = process.env.BROWSER || 'chromium';
const all = fs.readdirSync(path.join(ROOT, 'tests', 'browser')).filter(f => f.endsWith('.js') && !['page.js', 'engines.js'].includes(f)).map(f => f.slice(0, -3));
const asked = process.argv.slice(2).filter(a => !a.startsWith('-')), suites = asked.length ? asked : all;
const ON_ACTIONS = !!process.env.GITHUB_ACTIONS, oneLine = text => text.replace(/%/g, '%25').replace(/\r?\n/g, '%0A');

function run(suite) {
  return new Promise(done => {
    const file = suite === 'net' ? 'tests/net.test.js' : `tests/browser/${suite}.js`;
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', file], { cwd: ROOT, env: { ...process.env, BROWSER: engine, NEED_BROWSER: '1', SHOTS: path.join(OUT, 'pictures') } });
    let text = '';
    for (const out of [child.stdout, child.stderr]) out.on('data', part => { text += part; });
    child.on('close', code => {
      fs.writeFileSync(path.join(OUT, `${engine}-${suite}.tap`), text);
      const count = what => +(new RegExp(`^# ${what} (\\d+)`, 'm').exec(text) || [0, 0])[1];
      // The innermost tests only: a group fails because of what is in it.
      const blocks = text.split(/\n(?= *(?:not )?ok \d+ - )/), failed = blocks.filter(b => /^ *not ok /.test(b) && !/subtests? failed|type: 'suite'/.test(b));
      const left = blocks.map(b => /^ *ok \d+ - (.*?) # SKIP ?(.*)/.exec(b)).filter(Boolean).map(([, name, why]) => ({ name, why })), cannot = `not run on ${engine}: `;
      const skipped = left.filter(({ why }) => !why.startsWith(cannot)).map(({ name, why }) => `${name} (${why})`);
      const notRun = left.filter(({ why }) => why.startsWith(cannot)).map(({ name, why }) => ({ name, why: why.slice(cannot.length) }));
      done({ suite, code, passed: count('pass'), failed: count('fail') + count('cancelled'), skipped, notRun, failures: failed.map(b => b.trim().slice(0, 1500)) });
    });
  });
}

(async () => {
  fs.mkdirSync(path.join(OUT, 'pictures'), { recursive: true });
  const results = [];
  for (const suite of suites) {
    const began = Date.now(), r = await run(suite);
    results.push(r);
    console.log(`${r.code || r.skipped.length ? '✗' : '✓'} ${engine} ${suite}: ${r.passed} passed, ${r.failed} failed, ${r.skipped.length} skipped, ${r.notRun.length} not run, ${Math.round((Date.now() - began) / 1000)} s`);
    for (const f of r.failures) console.log(f.replace(/^/gm, '    '));
    for (const s of r.skipped) console.log(`    skipped: ${s}`);
    for (const { name, why } of r.notRun) console.log(`    not run: ${name} (${why})`);
    if (ON_ACTIONS) for (const f of r.failures) console.log(`::error title=${engine} ${suite}::${oneLine(f.slice(0, 900))}`);
  }
  const sum = pick => results.reduce((n, r) => n + pick(r), 0);
  const bad = results.filter(r => r.code || r.skipped.length || !r.passed);
  const line = `${engine}: ${sum(r => r.passed)} passed, ${sum(r => r.failed)} failed, ${sum(r => r.skipped.length)} skipped, ${sum(r => r.notRun.length)} not run`;
  console.log(line);
  if (ON_ACTIONS) console.log(`::notice title=Browser tests::${line}`);
  const missed = results.flatMap(r => r.notRun.map(n => ({ suite: r.suite, ...n })));
  const list = missed.length ? `Not run in ${engine}, and not counted as passed:\n\n${missed.map(n => `- ${n.suite}: ${n.name}. Reason: ${n.why}`).join('\n')}\n\n` : '';
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${line}\n\n| Suite | Passed | Failed | Skipped | Not run |\n| --- | --- | --- | --- | --- |\n${results.map(r => `| ${r.suite} | ${r.passed} | ${r.failed} | ${r.skipped.length} | ${r.notRun.length} |`).join('\n')}\n\n${list}`);
  process.exitCode = bad.length ? 1 : 0;
})();
