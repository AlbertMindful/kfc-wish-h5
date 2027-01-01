// Each export owns its stream, callbacks and file name, even after a session switch.
function createReplayCapture(button, status, download) {
  let current = null;
  const supported = !!(navigator.mediaDevices?.getDisplayMedia && window.MediaRecorder);

  function reset(job) {
    clearTimeout(job.timer);
    job.replayer.off?.('finish', job.finish);
    job.stream?.getTracks().forEach(track => track.stop());
    job.stream = null;
    if (current !== job) return;
    current = null;
    message('');
    button.textContent = '导出视频';
    button.classList.remove('danger');
    button.disabled = false;
  }

  function stop(job = current) {
    if (!job || job !== current) return;
    try {
      if (job.recorder && job.recorder.state !== 'inactive') job.recorder.stop();
    } finally {
      reset(job);
    }
  }

  function message(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  function prepare() {
    stop();
    message(supported ? '导出时请选择当前标签页，并勾选「共享标签页音频」。'
      : '此浏览器不支持标签页录制。可下载 JSON，在电脑上用项目脚本导出 MP4。');
    button.disabled = !supported;
  }

  async function start(player, payload, mount) {
    if (current) return stop();
    if (!player || !payload || !supported) return;
    const job = { replayer: player.getReplayer(), chunks: [], payload: { sessionId: payload.sessionId, playerName: payload.playerName } };
    current = job;
    job.finish = () => {
      if (job === current) job.timer = setTimeout(() => stop(job), 350);
    };
    button.disabled = true;
    try {
      const stream = job.stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30, displaySurface: 'browser' },
        audio: true, preferCurrentTab: true, selfBrowserSurface: 'include',
        systemAudio: 'exclude',
      });
      if (current !== job) return reset(job);
      const video = stream.getVideoTracks()[0];
      const surface = video?.getSettings?.().displaySurface;
      if (!video || (surface && surface !== 'browser')) {
        throw new Error('请选择当前标签页，避免录入桌面或其他窗口。');
      }
      if (!stream.getAudioTracks().some(t => t.readyState === 'live' && t.enabled)) {
        throw new Error('没有收到音轨。请重新导出，选择当前标签页并勾选「共享标签页音频」。');
      }
      video.addEventListener('ended', () => stop(job), { once: true });
      for (const track of stream.getAudioTracks()) {
        track.addEventListener?.('ended', () => {
          if (current !== job) return;
          stop(job);
          message('标签页音频已中断，录制已停止。');
        }, { once: true });
      }
      // A stable frame survives rrweb replacing the iframe on seek and rotation.
      const frame = mount.querySelector('.rr-player__frame');
      if (frame && video.cropTo && window.CropTarget?.fromElement) {
        try {
          await video.cropTo(await CropTarget.fromElement(frame));
        } catch (_) {
          throw new Error('无法定位播放器，请确认共享的是当前回放标签页。');
        }
      } else if (!confirm('此浏览器无法裁剪画面，将录下整个所选标签页（包括会话列表）。继续吗？')) {
        return reset(job);
      }
      if (current !== job) return reset(job);
      const mimeType = [
        'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus',
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm', 'video/mp4',
      ].find(type => MediaRecorder.isTypeSupported?.(type));
      const recorder = job.recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
      recorder.addEventListener('dataavailable', e => {
        if (e.data?.size) job.chunks.push(e.data);
      });
      recorder.addEventListener('error', () => {
        job.failed = true;
        const active = current === job;
        reset(job);
        if (active) message('录制中断，请重试或导出 JSON。');
      });
      recorder.addEventListener('stop', () => {
        const active = current === job;
        reset(job);
        if (job.failed) return;
        if (!job.chunks.length) {
          if (active || !current) message('未录到视频，请重新导出。');
          return;
        }
        const type = recorder.mimeType || job.chunks[0].type || mimeType || 'video/webm';
        const ext = type.includes('mp4') ? 'mp4' : 'webm';
        download(new Blob(job.chunks, { type }), job.payload, ext);
        job.chunks.length = 0;
      }, { once: true });
      mount.scrollIntoView?.({ block: 'nearest' });
      player.setSpeed?.(1);
      player.goto(0, false);
      job.replayer.on('finish', job.finish);
      recorder.start(250);
      button.disabled = false;
      button.textContent = '停止并导出';
      button.classList.add('danger');
      message('正在录制当前标签页的画面和声音，播放结束后自动下载。');
      player.play();
    } catch (error) {
      if (current === job) {
        job.failed = true;
        stop(job);
        message(error.name === 'NotAllowedError' ? '未授权或已取消录制，可重新选择当前标签页。'
          : '无法开始导出。' + error.message);
      } else reset(job);
    }
  }

  return { start, prepare, stop };
}
