// LIVE LENS WebRTC network configuration.
// STUN helps devices discover direct routes. For reliable connections across
// restrictive mobile networks, add a TURN server from a provider you trust.
// Example TURN entry:
// { urls: "turn:turn.example.com:3478", username: "YOUR_USERNAME", credential: "YOUR_PASSWORD" }
window.LIVE_LENS_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" }
];