const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");

initializeApp();

const db = getFirestore();
const messaging = getMessaging();

exports.sendChatPush = onDocumentCreated(
  {
    document: "chatRooms/{roomId}/messages/{messageId}",
    region: "asia-southeast1"
  },
  async (event) => {
    const message = event.data?.data();
    if (!message || !message.senderId) return;

    const roomId = event.params.roomId;
    const roomSnap = await db.collection("chatRooms").doc(roomId).get();
    if (!roomSnap.exists) return;

    const room = roomSnap.data() || {};
    const recipients = (room.participants || [])
      .filter(uid => uid && uid !== message.senderId);
    if (!recipients.length) return;

    const senderInfo = room.participantsInfo?.[message.senderId] || {};
    const senderName = String(senderInfo.fullName || senderInfo.username || "Member GMTC")
      .slice(0, 70);
    const messageText = String(message.text || "Mengirim pesan")
      .replace(/\\s+/g, " ")
      .slice(0, 120);

    for (const uid of recipients) {
      const subscriptions = await db.collection("users").doc(uid)
        .collection("pushSubscriptions").get();
      const devices = subscriptions.docs
        .map(doc => ({ ref: doc.ref, token: doc.data().token }))
        .filter(item => typeof item.token === "string" && item.token.length > 20);
      if (!devices.length) continue;

      const response = await messaging.sendEachForMulticast({
        tokens: devices.map(device => device.token),
        data: {
          type: "chat-message",
          title: senderName,
          body: messageText,
          roomId,
          url: "/app/?chatRoom=" + encodeURIComponent(roomId)
        },
        webpush: {
          headers: { Urgency: "high", TTL: "86400" }
        }
      });

      const staleTokens = [];
      response.responses.forEach((result, index) => {
        if (!result.success) {
          const code = result.error?.code || "";
          if (code.includes("registration-token-not-registered") ||
              code.includes("invalid-registration-token")) {
            staleTokens.push(devices[index].ref);
          }
        }
      });
      if (staleTokens.length) {
        await Promise.all(staleTokens.map(ref => ref.delete()));
      }
    }
  }
);
