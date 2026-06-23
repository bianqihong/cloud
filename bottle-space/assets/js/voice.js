// ============================================================
// 语音漂流瓶 — 语音模块
// 封装：录音器（MediaRecorder）+ 播放器（Audio）+ 语音识别/合成
// ============================================================

const Voice = (() => {
  // ---- 浏览器兼容检测 ----
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const hasRecognition = !!SpeechRecognition;
  const hasSynthesis = !!window.speechSynthesis;
  const hasRecording = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  if (!hasRecognition) console.log('[Voice] SpeechRecognition 不可用');
  if (!hasSynthesis)  console.log('[Voice] SpeechSynthesis 不可用');
  if (!hasRecording)  console.log('[Voice] getUserMedia 不可用，录音功能需 localhost 或 HTTPS');

  // ============================================================
  // 录音器（MediaRecorder）
  // ============================================================
  const recorder = (() => {
    let mediaRecorder = null;
    let stream = null;
    let chunks = [];
    let _resolveBlob = null;
    let _startTime = 0;
    let audioContext = null;
    let analyser = null;

    function isSupported() { return hasRecording; }

    /**
     * 开始录音
     * @returns {Promise<{ stop: function, getDuration: function }>}
     */
    function start() {
      return new Promise((resolve, reject) => {
        navigator.mediaDevices.getUserMedia({ audio: true })
          .then((s) => {
            stream = s;
            try {
              const AudioCtx = window.AudioContext || window.webkitAudioContext;
              if (AudioCtx) {
                audioContext = new AudioCtx();
                analyser = audioContext.createAnalyser();
                analyser.fftSize = 256;
                const source = audioContext.createMediaStreamSource(stream);
                source.connect(analyser);
              }
            } catch (_) { /* 静默降级 */ }
            const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
              ? 'audio/webm;codecs=opus' : 'audio/webm';
            mediaRecorder = new MediaRecorder(stream, { mimeType });
            chunks = [];
            _startTime = Date.now();

            mediaRecorder.ondataavailable = (e) => {
              if (e.data.size > 0) chunks.push(e.data);
            };

            mediaRecorder.onstop = () => {
              if (audioContext && audioContext.state !== 'closed') {
                audioContext.close().catch(() => {});
                audioContext = null;
                analyser = null;
              }
              if (stream) {
                stream.getTracks().forEach(t => t.stop());
                stream = null;
              }
              const blob = new Blob(chunks, { type: mimeType });
              if (_resolveBlob) _resolveBlob(blob);
            };

            mediaRecorder.start();
            resolve({
              /** 停止录音，返回 Promise<{ blob: Blob, duration: number }> */
              stop: () => new Promise((res) => {
                _resolveBlob = (blob) => res({
                  blob,
                  duration: Math.round((Date.now() - _startTime) / 1000),
                });
                if (mediaRecorder && mediaRecorder.state !== 'inactive') {
                  mediaRecorder.stop();
                }
              }),
              /** 获取当前录音时长（秒） */
              getDuration: () => (Date.now() - _startTime) / 1000,
            });
          })
          .catch((err) => {
            const msg = (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
              ? '无法访问麦克风，请检查浏览器权限'
              : '录音功能不可用，请使用 localhost 或 HTTPS 打开页面';
            reject(new Error(msg));
          });
      });
    }

    function getAnalyser() { return analyser; }

    /** 强制停止录音 */
    function stop() {
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
      }
    }

    return { start, stop, isSupported, getAnalyser };
  })();

  // ============================================================
  // 播放器（Audio）
  // ============================================================
  const player = (() => {
    let _currentAudio = null;
    let _currentUrl = null;

    /**
     * 播放音频 Blob
     * @returns {{ stop: function, audio: HTMLAudioElement }}
     */
    function play(blob) {
      stop();
      const url = URL.createObjectURL(blob);
      _currentUrl = url;
      const audio = new Audio(url);
      _currentAudio = audio;
      audio.play().catch(e => console.error('[Voice] 播放失败:', e));
      return {
        stop: () => { audio.pause(); audio.currentTime = 0; },
        audio,
      };
    }

    /** 停止播放 */
    function stop() {
      if (_currentAudio) {
        _currentAudio.pause();
        _currentAudio.currentTime = 0;
        _currentAudio = null;
      }
      if (_currentUrl) {
        URL.revokeObjectURL(_currentUrl);
        _currentUrl = null;
      }
    }

    /**
     * 创建带控件的 <audio> 元素
     * @returns {HTMLAudioElement}
     */
    function createElement(blob) {
      const url = URL.createObjectURL(blob);
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.src = url;
      audio._blobUrl = url;
      return audio;
    }

    /** 清理音频元素的 blob URL */
    function cleanupElement(audioEl) {
      if (audioEl && audioEl._blobUrl) {
        URL.revokeObjectURL(audioEl._blobUrl);
        audioEl._blobUrl = null;
      }
    }

    return { play, stop, createElement, cleanupElement };
  })();

  // ============================================================
  // 播放时波形可视化（Web Audio API）
  // ============================================================
  const visualizer = (() => {
    /**
     * 为已有 <audio> 元素创建可视化分析器
     * @param {HTMLAudioElement} audioEl - 音频元素
     * @returns {{ analyser: AnalyserNode, disconnect: function } | null}
     */
    function attachToAudio(audioEl) {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        const ctx = new AudioCtx();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        const source = ctx.createMediaElementSource(audioEl);
        source.connect(analyser);
        analyser.connect(ctx.destination);
        return {
          analyser,
          disconnect: () => {
            ctx.close().catch(() => {});
          }
        };
      } catch (_) {
        return null;
      }
    }

    return { attachToAudio };
  })();

  // ============================================================
  // 语音识别（SpeechRecognition）— 保留兼容
  // ============================================================
  let _recognition = null;

  function startSpeechRecognition(onResult, onError) {
    if (!hasRecognition) {
      if (typeof onError === 'function') onError('您的浏览器不支持语音识别');
      return null;
    }
    if (_recognition) { try { _recognition.stop(); } catch (_) {} }
    _recognition = new SpeechRecognition();
    _recognition.lang = 'zh-CN';
    _recognition.interimResults = true;
    _recognition.continuous = true;
    _recognition.maxAlternatives = 1;
    _recognition.onresult = (event) => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      if (typeof onResult === 'function') onResult({ text: transcript, isFinal: event.results[event.results.length - 1].isFinal });
    };
    _recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'permission-denied') {
        if (typeof onError === 'function') onError('无法访问麦克风，请检查权限');
      } else if (event.error !== 'aborted' && typeof onError === 'function') {
        onError('语音识别出错: ' + event.error);
      }
      _recognition = null;
    };
    _recognition.onend = () => { _recognition = null; };
    try { _recognition.start(); } catch (_) {
      if (typeof onError === 'function') onError('启动语音识别失败');
      _recognition = null;
      return null;
    }
    return { stop: () => { try { _recognition?.stop(); } catch (_) {} _recognition = null; } };
  }

  // ============================================================
  // 语音合成（SpeechSynthesis）— 保留兼容
  // ============================================================
  let _currentUtterance = null;

  function speakText(text) {
    if (!hasSynthesis || !text) return null;
    const synth = window.speechSynthesis;
    synth.cancel();
    _currentUtterance = null;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-CN';
    utterance.rate = 0.9;
    utterance.pitch = 1.0;
    utterance.onend = () => { _currentUtterance = null; };
    utterance.onerror = () => { _currentUtterance = null; };
    _currentUtterance = utterance;
    synth.speak(utterance);
    return { stop: () => { synth.cancel(); _currentUtterance = null; }, isSpeaking: () => !!_currentUtterance && synth.speaking };
  }

  function stopAll() {
    if (hasSynthesis) { window.speechSynthesis.cancel(); _currentUtterance = null; }
  }

  // ============================================================
  // ★ 声音地图：波形提取
  // ============================================================
  const waveformExtractor = (() => {
    const TARGET_POINTS = 256;

    /**
     * 从音频 Blob 提取波形采样点
     * @param {Blob} audioBlob - 音频 Blob
     * @returns {Promise<number[] | null>} 波形数据数组，失败返回 null
     */
    async function extractWaveform(audioBlob) {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx || !audioBlob) return null;

        const audioCtx = new AudioCtx();
        const arrayBuffer = await audioBlob.arrayBuffer();
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);

        // 获取单声道数据（多声道则取第一声道）
        const rawData = audioBuffer.getChannelData(0);
        const rawLen = rawData.length;

        // 下采样到目标点数
        const step = Math.max(1, Math.floor(rawLen / TARGET_POINTS));
        const samples = [];
        for (let i = 0; i < TARGET_POINTS; i++) {
          const srcIdx = Math.min(i * step, rawLen - 1);
          // 取该点附近 N 个采样的绝对值平均值
          let sum = 0;
          const windowSize = Math.min(step, rawLen - srcIdx);
          for (let j = 0; j < windowSize; j++) {
            sum += Math.abs(rawData[srcIdx + j]);
          }
          samples.push(Math.round((sum / windowSize) * 1000) / 1000);
        }

        await audioCtx.close();
        return samples;
      } catch (err) {
        console.warn('[Voice] 波形提取失败:', err.message);
        return null;
      }
    }

    return { extractWaveform, TARGET_POINTS };
  })();

  // ============================================================
  // 暴露 API
  // ============================================================
  console.log('[Voice] 语音模块已就绪（录音:' + (hasRecording ? '✓' : '✗') + ' 识别:' + (hasRecognition ? '✓' : '✗') + ' 合成:' + (hasSynthesis ? '✓' : '✗') + '）');
  return {
    recorder, player, visualizer, waveformExtractor,
    startSpeechRecognition, speakText, stopAll,
    hasRecognition, hasSynthesis,
    hasRecording: () => hasRecording,
  };
})();

window.Voice = Voice;