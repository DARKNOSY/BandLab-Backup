registerProcessor("rec", class extends AudioWorkletProcessor { process(i) { const c = i[0]; if (c.length) this.port.postMessage({ t: currentTime, chs: c.map(x => x.slice()) }); return true; } });
