/* 浏览器内 Clang 判题 Worker：在独立线程里执行用户程序。
   主线程按测试点计时，超时会直接 terminate 这个 Worker，死循环不会卡住页面。 */
import { WASI, File, OpenFile, ConsoleStdout } from './wasi/index.js';

let mod = null;

function errText(e) {
  const msg = String((e && e.message) || e || '');
  if (/unreachable/i.test(msg)) return '段错误（非法内存访问或栈溢出）';
  return msg.slice(0, 600);
}

self.onmessage = async (ev) => {
  const msg = ev.data || {};
  if (msg.type === 'init') {
    mod = msg.module || null;
    self.postMessage({ type: 'ready' });
    return;
  }
  if (msg.type !== 'run') return;
  const { id, input } = msg;
  let stdout = '', stderr = '', ms = 0;
  try {
    if (!mod) {
      self.postMessage({ type: 'result', id, result: { status: 'RE', output: '', error: '没有可执行的程序', ms: 0 } });
      return;
    }
    const dec = new TextDecoder();
    const fds = [
      new OpenFile(new File(new TextEncoder().encode(input == null ? '' : String(input)))),
      new ConsoleStdout((d) => { stdout += dec.decode(d, { stream: true }); }),
      new ConsoleStdout((d) => { stderr += dec.decode(d, { stream: true }); })
    ];
    const wasi = new WASI([], [], fds);
    const t0 = performance.now();
    let exitCode = 0;
    try {
      const instance = await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: wasi.wasiImport });
      try { wasi.start(instance); }
      catch (e) {
        if (e && e.name === 'WASIProcExit') {
          exitCode = typeof e.exitCode === 'number' ? e.exitCode : (e.returnValue || 0);
        } else {
          throw e;
        }
      }
    } catch (e) {
      ms = Math.round(performance.now() - t0);
      self.postMessage({ type: 'result', id, result: { status: 'RE', output: stdout, error: errText(e), ms } });
      return;
    }
    ms = Math.round(performance.now() - t0);
    if (exitCode !== 0) {
      self.postMessage({ type: 'result', id, result: { status: 'RE', output: stdout, error: '程序退出码 ' + exitCode, ms } });
      return;
    }
    if (stderr.trim()) {
      self.postMessage({ type: 'result', id, result: { status: 'RE', output: stdout, error: stderr.trim().slice(0, 600), ms } });
      return;
    }
    self.postMessage({ type: 'result', id, result: { status: 'OK', output: stdout, error: '', ms } });
  } catch (e) {
    self.postMessage({ type: 'result', id, result: { status: 'RE', output: stdout, error: errText(e), ms } });
  }
};
