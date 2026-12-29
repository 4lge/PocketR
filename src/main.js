import { WebR, ChannelType } from "webr";

const statusLabel = document.getElementById("statusLabel");
const runBtn = document.getElementById("runBtn");
const clearBtn = document.getElementById("clearBtn");
const downloadPlotBtn = document.getElementById("downloadPlotBtn");
const codeEditor = document.getElementById("codeEditor");
const outputPane = document.getElementById("outputPane");
const consoleOutput = document.getElementById("consoleOutput");
const plotContainer = document.getElementById("plotContainer");
const cliInput = document.getElementById("cliInput");

const baseDir = window.location.href.substring(0, window.location.href.lastIndexOf("/") + 1);
const webR = new WebR({ channelType: ChannelType.PostMessage, baseUrl: baseDir + "webr/" });

const cmdHistory = [];
let historyIdx = -1;

async function initR() {
  try {
    await webR.init();
    statusLabel.textContent = "✅ R bereit (Offline Wasm)";
    runBtn.disabled = false;
    cliInput.disabled = false;
    runScript();
  } catch (err) {
    statusLabel.textContent = "❌ Fehler beim Laden von webR";
    consoleOutput.textContent = err?.message || String(err);
  }
}

async function executeR(code, { clearBefore = false, echoCommand = null } = {}) {
  if (!code.trim()) return;
  runBtn.disabled = true;
  cliInput.disabled = true;

  if (clearBefore) {
    consoleOutput.textContent = "";
    plotContainer.innerHTML = "";
    downloadPlotBtn.disabled = true;
    outputPane.querySelectorAll(".cli-entry").forEach(el => el.remove());
  }

  try {
    await webR.FS.writeFile("/tmp/user_script.R", new TextEncoder().encode(code));
    const rRunner = [
      ".out_file <- \"/tmp/out_text.txt\"",
      "if (file.exists(.out_file)) unlink(.out_file)",
      clearBefore ? "while (dev.cur() > 1) invisible(dev.off())" : "",
      "if (dev.cur() == 1 && requireNamespace(\"webr\", quietly = TRUE)) webr::canvas(width = 800, height = 520)",
      ".out_lines <- capture.output({",
      "  .exprs <- parse(file = \"/tmp/user_script.R\", encoding = \"UTF-8\")",
      "  for (.i in seq_along(.exprs)) {",
      "    .val <- withVisible(eval(.exprs[[.i]], envir = .GlobalEnv))",
      "    if (.val$visible) print(.val$value)",
      "  }",
      "}, type = \"output\")",
      "writeLines(.out_lines, .out_file)"
    ].filter(Boolean).join("\n");

    await webR.evalRVoid(rRunner);

    // Alle WebR-Canvas-Ebenen (hist + abline + Text) nacheinander auf dasselbe Canvas zeichnen
    const msgs = await webR.flush();
    const canvasMsgs = msgs.filter(m => m.type === "canvas");
    if (canvasMsgs.some(m => m.data?.event === "canvasImage")) {
      let canvas = plotContainer.querySelector("canvas");
      if (!canvas || clearBefore) {
        plotContainer.innerHTML = "";
        canvas = document.createElement("canvas");
        const firstImg = canvasMsgs.find(m => m.data?.event === "canvasImage" && m.data.image)?.data.image;
        canvas.width = firstImg ? firstImg.width : 800;
        canvas.height = firstImg ? firstImg.height : 520;
        canvas.style.maxWidth = "100%";
        canvas.style.borderRadius = "8px";
        canvas.style.background = "#fff";
        plotContainer.appendChild(canvas);
      }
      const ctx = canvas.getContext("2d");
      for (const msg of canvasMsgs) {
        if (msg.data?.event === "canvasNewPage") {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        } else if (msg.data?.event === "canvasImage" && msg.data.image) {
          ctx.drawImage(msg.data.image, 0, 0);
        }
      }
      downloadPlotBtn.disabled = false;
    }

    let outText = "";
    try {
      const txtBytes = await webR.FS.readFile("/tmp/out_text.txt");
      outText = new TextDecoder().decode(txtBytes).trim();
    } catch {}

    if (echoCommand) {
      const cmdPre = document.createElement("pre");
      cmdPre.className = "cmd-echo cli-entry";
      cmdPre.textContent = "> " + echoCommand;
      outputPane.insertBefore(cmdPre, plotContainer);
      if (outText) {
        const outPre = document.createElement("pre");
        outPre.className = "cli-entry";
        outPre.textContent = outText;
        outputPane.insertBefore(outPre, plotContainer);
      }
    } else {
      consoleOutput.textContent = outText || "(Keine Textausgabe)";
    }
  } catch (err) {
    const errPre = document.createElement("pre");
    errPre.className = "cli-entry";
    errPre.style.color = "#ff7b72";
    errPre.textContent = "R-Fehler:\n" + (err?.message || String(err));
    outputPane.insertBefore(errPre, plotContainer);
  } finally {
    runBtn.disabled = false;
    cliInput.disabled = false;
    outputPane.scrollTop = outputPane.scrollHeight;
    if (echoCommand) cliInput.focus();
  }
}

const runScript = () => executeR(codeEditor.value, { clearBefore: true });
runBtn.addEventListener("click", runScript);
downloadPlotBtn.addEventListener("click", () => {
  const canvas = plotContainer.querySelector("canvas");
  if (!canvas) return;
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = "pocketr-plot-" + Date.now() + ".png";
  a.click();
});
clearBtn.addEventListener("click", () => {
  downloadPlotBtn.disabled = true;
  consoleOutput.textContent = "";
  plotContainer.innerHTML = "";
  outputPane.querySelectorAll(".cli-entry").forEach(el => el.remove());
});
codeEditor.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); runScript(); }
});
cliInput.addEventListener("keydown", e => {
  if (e.key === "Enter") {
    const cmd = cliInput.value.trim();
    if (!cmd) return;
    cmdHistory.push(cmd);
    historyIdx = cmdHistory.length;
    cliInput.value = "";
    executeR(cmd, { clearBefore: false, echoCommand: cmd });
  } else if (e.key === "ArrowUp" && historyIdx > 0) {
    cliInput.value = cmdHistory[--historyIdx]; e.preventDefault();
  } else if (e.key === "ArrowDown") {
    cliInput.value = historyIdx < cmdHistory.length - 1 ? cmdHistory[++historyIdx] : (historyIdx = cmdHistory.length, ""); e.preventDefault();
  }
});

initR();
