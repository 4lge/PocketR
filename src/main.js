import { WebR, ChannelType } from 'webr';

const statusLabel = document.getElementById('statusLabel');
const runBtn = document.getElementById('runBtn');
const clearBtn = document.getElementById('clearBtn');
const codeEditor = document.getElementById('codeEditor');
const outputPane = document.getElementById('outputPane');
const consoleOutput = document.getElementById('consoleOutput');
const plotContainer = document.getElementById('plotContainer');
const cliInput = document.getElementById('cliInput');

const webrBaseUrl = new URL('./webr/', window.location.href).href;
const webR = new WebR({ channelType: ChannelType.PostMessage, baseUrl: webrBaseUrl });

let shelter = null;
const cmdHistory = [];
let historyIdx = -1;

async function initR() {
  try {
    await webR.init();
    shelter = await new webR.Shelter();
    statusLabel.textContent = '✅ R bereit (Offline Wasm)';
    runBtn.disabled = false;
    cliInput.disabled = false;
    runScript();
  } catch (err) {
    statusLabel.textContent = '❌ Fehler beim Laden von webR';
    consoleOutput.textContent = String(err);
  }
}

async function executeR(code, { clearBefore = false, echoCommand = null } = {}) {
  if (!shelter || !code.trim()) return;
  runBtn.disabled = true;
  cliInput.disabled = true;

  if (clearBefore) {
    consoleOutput.textContent = '';
    plotContainer.innerHTML = '';
    outputPane.querySelectorAll('.cli-entry').forEach(el => el.remove());
  }

  try {
    await webR.objs.globalEnv.bind('user_code_str', code);
    const result = await shelter.captureR(`
      .plot_file <- "/tmp/out_plot.png"
      if (file.exists(.plot_file)) unlink(.plot_file)
      png(.plot_file, width = 800, height = 520, res = 110)
      dev.control("enable")
      eval(parse(text = user_code_str))
      .has_plot <- !is.null(recordPlot()[[1]])
      invisible(dev.off())
      if (!.has_plot && file.exists(.plot_file)) unlink(.plot_file)
    `, { withAutoprint: true, captureStreams: true });

    const textLines = result.output
      .filter(line => line.type === 'stdout' || line.type === 'stderr')
      .map(line => line.data);

    if (echoCommand) {
      const cmdPre = document.createElement('pre');
      cmdPre.className = 'cmd-echo cli-entry';
      cmdPre.textContent = '> ' + echoCommand;
      outputPane.insertBefore(cmdPre, plotContainer);

      if (textLines.length) {
        const outPre = document.createElement('pre');
        outPre.className = 'cli-entry';
        outPre.textContent = textLines.join('\n');
        outputPane.insertBefore(outPre, plotContainer);
      }
    } else {
      consoleOutput.textContent = textLines.length ? textLines.join('\n') : '(Keine Textausgabe)';
    }

    try {
      const pngBytes = await webR.FS.readFile('/tmp/out_plot.png');
      if (pngBytes && pngBytes.length > 0) {
        plotContainer.innerHTML = '';
        const blob = new Blob([pngBytes], { type: 'image/png' });
        const img = document.createElement('img');
        img.src = URL.createObjectURL(blob);
        plotContainer.appendChild(img);
      }
    } catch {
      // Kein Plot erzeugt
    }
  } catch (err) {
    const errPre = document.createElement('pre');
    errPre.className = 'cli-entry';
    errPre.style.color = '#ff7b72';
    errPre.textContent = 'R-Fehler:\n' + err.message;
    outputPane.insertBefore(errPre, plotContainer);
  } finally {
    await shelter.purge();
    runBtn.disabled = false;
    cliInput.disabled = false;
    outputPane.scrollTop = outputPane.scrollHeight;
    if (echoCommand) cliInput.focus();
  }
}

const runScript = () => executeR(codeEditor.value, { clearBefore: true });

runBtn.addEventListener('click', runScript);
clearBtn.addEventListener('click', () => {
  consoleOutput.textContent = '';
  plotContainer.innerHTML = '';
  outputPane.querySelectorAll('.cli-entry').forEach(el => el.remove());
});

codeEditor.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    runScript();
  }
});

cliInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const cmd = cliInput.value.trim();
    if (!cmd) return;
    cmdHistory.push(cmd);
    historyIdx = cmdHistory.length;
    cliInput.value = '';
    executeR(cmd, { clearBefore: false, echoCommand: cmd });
  } else if (e.key === 'ArrowUp') {
    if (historyIdx > 0) {
      historyIdx--;
      cliInput.value = cmdHistory[historyIdx];
    }
    e.preventDefault();
  } else if (e.key === 'ArrowDown') {
    if (historyIdx < cmdHistory.length - 1) {
      historyIdx++;
      cliInput.value = cmdHistory[historyIdx];
    } else {
      historyIdx = cmdHistory.length;
      cliInput.value = '';
    }
    e.preventDefault();
  }
});

initR();
