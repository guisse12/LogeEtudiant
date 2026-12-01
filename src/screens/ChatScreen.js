import React, { useState, useEffect, useRef } from 'react';
import { 
  StyleSheet, 
  Text, 
  View, 
  TextInput, 
  TouchableOpacity, 
  FlatList, 
  KeyboardAvoidingView, 
  Platform 
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { 
  collection, 
  addDoc, 
  query, 
  orderBy, 
  onSnapshot, 
  serverTimestamp, 
  doc, 
  setDoc,
  getDoc,
  updateDoc
} from 'firebase/firestore';
import { db, auth } from '../config/firebase';
import { sendAppNotification } from '../services/notificationService';

export default function ChatScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const { conversationId: initialConvId, recipientId, recipientName, propertyId, propertyTitle } = route.params || {};
  
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [conversationId, setConversationId] = useState(initialConvId);
  const [chatTitle, setChatTitle] = useState(recipientName || 'Discussion');
  const [targetRecipientId, setTargetRecipientId] = useState(recipientId);
  const [myDisplayName, setMyDisplayName] = useState(auth.currentUser?.displayName || 'Un utilisateur');
  const flatListRef = useRef(null);

  const currentUserId = auth.currentUser?.uid;

  // Récupérer le nom de l'expéditeur pour les notifications
  useEffect(() => {
    const fetchMyName = async () => {
      if (!currentUserId) return;
      try {
        const mySnap = await getDoc(doc(db, "users", currentUserId));
        if (mySnap.exists()) {
          const d = mySnap.data();
          const name = d.nomComplet || (d.prenom ? `${d.prenom} ${d.nom || ''}`.trim() : d.displayName) || 'Un utilisateur';
          setMyDisplayName(name);
        }
      } catch (e) {}
    };
    fetchMyName();
  }, [currentUserId]);

  // 1. Gestion dynamique du titre de l'en-tête (Nom du destinataire)
  useEffect(() => {
    if (recipientName) {
      setChatTitle(recipientName);
      navigation.setOptions({ title: recipientName });
    }

    if (recipientId) {
      setTargetRecipientId(recipientId);
      return;
    }

    const fetchOtherParticipantName = async () => {
      if (!initialConvId || !currentUserId) return;
      try {
        const convDocRef = doc(db, "conversations", initialConvId);
        const convSnap = await getDoc(convDocRef);
        
        if (convSnap.exists()) {
          const data = convSnap.data();
          const participants = data.participants || [];
          const otherUserId = participants.find(id => id !== currentUserId);

          if (otherUserId) {
            setTargetRecipientId(otherUserId);
            const userSnap = await getDoc(doc(db, "users", otherUserId));
            if (userSnap.exists()) {
              const userData = userSnap.data();
              const name = userData.displayName || userData.nom || userData.prenom || 'Utilisateur';
              setChatTitle(name);
              navigation.setOptions({ title: name });
            }
          }
        }
      } catch (error) {
        console.error("Erreur récupération nom utilisateur :", error);
      }
    };

    fetchOtherParticipantName();
  }, [initialConvId, recipientName, recipientId, currentUserId]);

  // 2. Écouter les messages de la conversation en temps réel
  useEffect(() => {
    if (!conversationId) return;

    const messagesQuery = query(
      collection(db, "conversations", conversationId, "messages"),
      orderBy("createdAt", "asc")
    );

    const unsubscribe = onSnapshot(
      messagesQuery, 
      (snapshot) => {
        const msgs = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setMessages(msgs);
      },
      (error) => {
        console.warn("[CHAT] Erreur écoute messages :", error?.message || error);
      }
    );

    return () => unsubscribe();
  }, [conversationId]);

  // 3. Envoyer un message texte
  const sendMessage = async () => {
    if (!inputText.trim() || !currentUserId) return;

    const textToSend = inputText.trim();
    setInputText('');

    try {
      let activeConvId = conversationId;

      if (!activeConvId) {
        if (!recipientId) return;
        
        const newConvRef = doc(collection(db, "conversations"));
        activeConvId = newConvRef.id;

        await setDoc(newConvRef, {
          participants: [currentUserId, recipientId],
          propertyId: propertyId || null,
          propertyTitle: propertyTitle || "Logement",
          createdAt: serverTimestamp(),
          dernierMessage: textToSend,
          updatedAt: serverTimestamp(),
        });

        setConversationId(activeConvId);
      } else {
        const convRef = doc(db, "conversations", activeConvId);
        await updateDoc(convRef, {
          dernierMessage: textToSend,
          updatedAt: serverTimestamp(),
        });
      }

      await addDoc(collection(db, "conversations", activeConvId, "messages"), {
        type: 'text',
        text: textToSend,
        senderId: currentUserId,
        createdAt: serverTimestamp(),
      });

      const destId = targetRecipientId || recipientId;
      if (destId && destId !== currentUserId) {
        sendAppNotification({
          userId: destId,
          title: `Nouveau message de ${myDisplayName}`,
          body: textToSend,
          type: 'chat',
          data: {
            conversationId: activeConvId,
            recipientId: currentUserId,
            recipientName: myDisplayName,
          },
        }).catch((err) => console.log('[CHAT NOTIF] Erreur :', err));
      }

    } catch (error) {
      console.error("Erreur lors de l'envoi du message :", error);
    }
  };

  return (
    <KeyboardAvoidingView 
      style={styles.container} 
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <FlatList
        ref={flatListRef}
        data={messages}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => {
          const isMe = item.senderId === currentUserId;
          return (
            <View style={[styles.messageBubble, isMe ? styles.myMessage : styles.otherMessage]}>
              <Text style={[styles.messageText, isMe ? styles.myMessageText : styles.otherMessageText]}>
                {item.text}
              </Text>
            </View>
          );
        }}
        contentContainerStyle={styles.messageList}
        onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
      />

      {/* ZONE DE SAISIE PAR ÉCRIT UNIQUEMENT */}
      <View style={[styles.inputContainer, { paddingBottom: Math.max(10, insets.bottom) }]}>
        <TextInput
          style={styles.input}
          placeholder="Écrivez votre message..."
          placeholderTextColor="#94A3B8"
          value={inputText}
          onChangeText={setInputText}
          multiline
          maxLength={500}
        />
        <TouchableOpacity 
          style={[styles.sendButton, !inputText.trim() && styles.sendButtonDisabled]} 
          onPress={sendMessage}
          disabled={!inputText.trim()}
          activeOpacity={0.8}
        >
          <Ionicons name="send" size={16} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  messageList: { padding: 15, paddingBottom: 20 },
  messageBubble: {
    maxWidth: '75%',
    padding: 12,
    borderRadius: 16,
    marginBottom: 10,
  },
  myMessage: {
    backgroundColor: '#003880',
    alignSelf: 'flex-end',
    borderBottomRightRadius: 2,
  },
  otherMessage: {
    backgroundColor: '#FFFFFF',
    alignSelf: 'flex-start',
    borderBottomLeftRadius: 2,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  messageText: { fontSize: 15, lineHeight: 21 },
  myMessageText: { color: '#FFFFFF' },
  otherMessageText: { color: '#1E293B' },
  inputContainer: {
    flexDirection: 'row',
    padding: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    alignItems: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    maxHeight: 100,
    fontSize: 15,
    color: '#1E293B',
  },
  sendButton: {
    marginLeft: 10,
    backgroundColor: '#003880',
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: '#94A3B8',
    opacity: 0.6,
  },
});
