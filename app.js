(() => {
  const $ = id => document.getElementById(id);
  const els = {
    room: $("roomCode"), cameraRole: $("cameraRole"), viewerRole: $("viewerRole"),
    roleHelp: $("roleHelp"), connect: $("connectBtn"), disconnect: $("disconnectBtn"),
    generate: $("generateBtn"), local: $("localVideo"), remote: $("remoteVideo"),
    empty: $("emptyState"), title: $("videoTitle"), tag: $("videoTag"),
    status: $("connectionLabel"), server: $("serverStatus"), peer: $("peerStatus"),
    roomInfo: $("roomInfo"), liveDot: $("liveDot"), mute: $("muteBtn"),
    video: $("videoBtn"), flip: $("flipBtn"), full: $("fullBtn"), stage: $("videoStage")
  };

  let role = "camera", ws = null, localStream = null, facing = "environment";
  let peers = new Map(), roomJoined = false, micEnabled = true, videoEnabled = true;
  const iceServers = window.LIVE_LENS_ICE_SERVERS || [{ urls: "stun:stun.l.google.com:19302" }];

  function setStatus(text) { els.status.textContent = text; }
  function info(title, detail) {
    els.roomInfo.querySelector("strong").textContent = title;
    els.roomInfo.querySelector("span").textContent = detail;
  }
  function setRole(next) {
    role = next;
    els.cameraRole.classList.toggle("active", role === "camera");
    els.viewerRole.classList.toggle("active", role === "viewer");
    els.roleHelp.textContent = role === "camera"
      ? "This phone will broadcast its camera to other devices in your room."
      : "This phone will receive the live camera feed from the camera device.";
    els.connect.textContent = role === "camera" ? "Start camera & connect →" : "Connect as viewer →";
  }
  els.cameraRole.onclick = () => setRole("camera");
  els.viewerRole.onclick = () => setRole("viewer");

  function makeCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "LENS";
    for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
    els.room.value = out;
  }
  els.generate.onclick = makeCode;
  makeCode();

  function showLocal() {
    els.remote.classList.remove("visible");
    els.local.classList.add("visible");
    els.empty.style.display = "none";
    els.title.textContent = "Camera preview";
    els.tag.textContent = "LOCAL PREVIEW";
    els.liveDot.classList.add("on");
  }
  function showRemote() {
    els.local.classList.remove("visible");
    els.remote.classList.add("visible");
    els.empty.style.display = "none";
    els.title.textContent = "Remote camera";
    els.tag.textContent = "LIVE STREAM";
    els.liveDot.classList.add("on");
  }
  function showEmpty() {
    els.local.classList.remove("visible");
    els.remote.classList.remove("visible");
    els.empty.style.display = "flex";
    els.liveDot.classList.remove("on");
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera access needs HTTPS (or localhost). Open this site using a secure HTTPS address.");
    }
    if (localStream) localStream.getTracks().forEach(t => t.stop());
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    els.local.srcObject = localStream;
    showLocal();
    els.mute.disabled = els.video.disabled = els.flip.disabled = false;
    els.mute.textContent = "Mic on";
    els.video.textContent = "Camera on";
    micEnabled = videoEnabled = true;
  }

  function send(data) {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
  }
  function closePeer(id) {
    const pc = peers.get(id);
    if (pc) { pc.onicecandidate = null; pc.ontrack = null; pc.close(); peers.delete(id); }
    els.peer.textContent = peers.size ? "Connected" : "Waiting";
  }
  function closeAllPeers() { [...peers.keys()].forEach(closePeer); }

  async function createPeer(peerId, shouldOffer) {
    if (peers.has(peerId)) return peers.get(peerId);
    const pc = new RTCPeerConnection({ iceServers });
    peers.set(peerId, pc);
    if (role === "camera" && localStream) {
      localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
    }
    pc.onicecandidate = event => {
      if (event.candidate) send({ type: "ice", to: peerId, data: event.candidate });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        els.peer.textContent = "Connected";
        info("Device connected", "Live peer-to-peer video connection established.");
      } else if (["failed", "disconnected"].includes(pc.connectionState)) {
        els.peer.textContent = pc.connectionState;
      }
    };
    pc.ontrack = event => {
      const stream = event.streams?.[0] || new MediaStream([event.track]);
      els.remote.srcObject = stream;
      els.remote.play().catch(() => {});
      showRemote();
      els.peer.textContent = "Video connected";
      info("Live camera connected", "You are receiving video from the camera phone.");
    };
    if (shouldOffer) {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      send({ type: "offer", to: peerId, data: pc.localDescription });
    }
    return pc;
  }

  async function handleSignal(msg) {
    try {
      if (msg.type === "peer-joined") {
        if (role === "camera" && msg.peer.role === "viewer") await createPeer(msg.peer.id, true);
      } else if (msg.type === "offer") {
        const pc = await createPeer(msg.from, false);
        await pc.setRemoteDescription(new RTCSessionDescription(msg.data));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        send({ type: "answer", to: msg.from, data: pc.localDescription });
      } else if (msg.type === "answer") {
        const pc = peers.get(msg.from);
        if (pc) await pc.setRemoteDescription(new RTCSessionDescription(msg.data));
      } else if (msg.type === "ice") {
        const pc = peers.get(msg.from);
        if (pc) {
          try { await pc.addIceCandidate(new RTCIceCandidate(msg.data)); } catch (e) { console.warn("ICE candidate:", e); }
        }
      } else if (msg.type === "peer-left") {
        closePeer(msg.peerId);
        info("A device left", "Waiting for another device to join this room.");
        if (role === "viewer" && peers.size === 0) showEmpty();
      } else if (msg.type === "error") {
        throw new Error(msg.message);
      }
    } catch (err) {
      info("Connection issue", err.message || "Could not establish the video connection.");
      console.error(err);
    }
  }

  async function connect() {
    const room = els.room.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    if (room.length < 4) { info("Room code required", "Enter a room code with at least 4 characters."); return; }
    els.room.value = room;
    els.connect.disabled = true;
    try {
      if (role === "camera") await startCamera();
      const signalingURL = window.LIVE_LENS_SIGNALING_URL;
      if (!signalingURL) {
        throw new Error("Signaling server URL is missing. Check that config.js loads before app.js.");
      }
      ws = new WebSocket(signalingURL);
      ws.onopen = () => {
        els.server.textContent = "Connected";
        setStatus("Joining room");
        send({ type: "join", room, role });
      };
      ws.onmessage = async event => {
        const msg = JSON.parse(event.data);
        if (msg.type === "joined") {
          roomJoined = true;
          els.disconnect.disabled = false;
          els.connect.textContent = "Connected";
          els.room.readOnly = true;
          setStatus(`Room ${msg.room}`);
          info(`Room ${msg.room} is ready`, role === "camera" ? "Waiting for a viewer to join with this code." : "Joined. Waiting for the camera phone to publish video.");
          if (role === "camera") els.peer.textContent = "Waiting for viewer";
          for (const peer of msg.peers || []) {
            if (role === "camera" && peer.role === "viewer") await createPeer(peer.id, true);
          }
        } else {
          await handleSignal(msg);
        }
      };
      ws.onerror = () => {
        els.server.textContent = "Connection error";
        info("Server connection failed", "Could not reach the Render signaling server. Check its URL and Render service status.");
      };
      ws.onclose = event => {
        els.server.textContent = "Not connected";
        if (roomJoined) setStatus("Disconnected");
        roomJoined = false;
        els.connect.disabled = false;
        if (els.connect.textContent === "Connected") {
          els.connect.textContent = role === "camera" ? "Start camera & connect →" : "Connect as viewer →";
        }
        if (event.code !== 1000) {
          info("Server disconnected", `Connection closed (code ${event.code}). Try connecting again.`);
        }
      };
    } catch (err) {
      info("Could not start", err.message || "Check camera permissions and try again.");
      setStatus("Ready to connect");
      els.connect.disabled = false;
      if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
    }
  }

  function disconnect() {
    send({ type: "leave" });
    if (ws) { ws.close(); ws = null; }
    closeAllPeers();
    if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
    els.local.srcObject = null; els.remote.srcObject = null;
    els.room.readOnly = false;
    els.disconnect.disabled = true;
    els.connect.disabled = false;
    els.connect.textContent = role === "camera" ? "Start camera & connect →" : "Connect as viewer →";
    els.mute.disabled = els.video.disabled = els.flip.disabled = true;
    els.peer.textContent = "Waiting";
    els.server.textContent = "Not connected";
    setStatus("Ready to connect");
    info("Disconnected", "Choose a role and connect with a room code.");
    showEmpty();
  }

  els.connect.onclick = connect;
  els.disconnect.onclick = disconnect;
  els.mute.onclick = () => {
    micEnabled = !micEnabled;
    localStream?.getAudioTracks().forEach(t => t.enabled = micEnabled);
    els.mute.textContent = micEnabled ? "Mic on" : "Mic off";
  };
  els.video.onclick = () => {
    videoEnabled = !videoEnabled;
    localStream?.getVideoTracks().forEach(t => t.enabled = videoEnabled);
    els.video.textContent = videoEnabled ? "Camera on" : "Camera off";
  };
  els.flip.onclick = async () => {
    if (!localStream) return;
    facing = facing === "environment" ? "user" : "environment";
    try {
      await startCamera();
      const newTrack = localStream.getVideoTracks()[0];
      for (const pc of peers.values()) {
        const sender = pc.getSenders().find(s => s.track?.kind === "video");
        if (sender) await sender.replaceTrack(newTrack);
      }
    } catch (err) {
      facing = facing === "environment" ? "user" : "environment";
      info("Could not switch camera", err.message);
    }
  };
  els.full.onclick = async () => {
    const video = els.remote.classList.contains("visible") ? els.remote : els.local;
    try {
      if (video.requestFullscreen) await video.requestFullscreen();
      else if (els.stage.requestFullscreen) await els.stage.requestFullscreen();
    } catch (_) {}
  };
  window.addEventListener("beforeunload", () => {
    send({ type: "leave" });
    closeAllPeers();
    localStream?.getTracks().forEach(t => t.stop());
  });
})();