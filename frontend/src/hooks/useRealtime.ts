'use client';

import { useEffect, useState, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { RealtimeChannel } from '@supabase/supabase-js';
import { io as socketIO, Socket } from 'socket.io-client';

export interface TypingUsers {
  [userId: string]: string;
}

export function useRealtime(
  roomId: string | null,
  userId: string | null,
  userName: string | null,
  onNewMessage: (message: any) => void
) {
  const [typingUsers, setTypingUsers] = useState<TypingUsers>({});
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const socketRef = useRef<Socket | null>(null);

  // Store callback in a mutable ref to prevent infinite render loops if consumer callback changes reference
  const onNewMessageRef = useRef(onNewMessage);
  
  useEffect(() => {
    onNewMessageRef.current = onNewMessage;
  }, [onNewMessage]);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const isMockMode = !supabaseUrl || 
                     supabaseUrl.includes('placeholder') || 
                     supabaseUrl.includes('your-supabase-project') ||
                     supabaseUrl.includes('[') ||
                     supabaseUrl.includes(']');

  useEffect(() => {
    // --- 1. LOCAL SOCKET.IO MODE ---
    if (isMockMode) {
      if (!roomId || !userId) {
        setTypingUsers((prev) => Object.keys(prev).length > 0 ? {} : prev);
        setOnlineUsers((prev) => prev.length > 0 ? [] : prev);
        socketRef.current = null;
        return;
      }

      const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
      const socket = socketIO(API_URL);

      // Join the websocket room
      socket.emit('join_room', { roomId, userId, userName: userName || 'Usuário' });

      // Handle new message broadcast
      socket.on('new_message', (message) => {
        onNewMessageRef.current(message);
      });

      // Handle typing status broadcast
      socket.on('typing', (payload) => {
        const { senderId, senderName, isTyping } = payload;
        setTypingUsers((prev) => {
          const next = { ...prev };
          if (isTyping) {
            next[senderId] = senderName;
          } else {
            delete next[senderId];
          }
          return next;
        });
      });

      // Handle online list sync
      socket.on('presence_sync', (users: string[]) => {
        setOnlineUsers(users);
      });

      socketRef.current = socket;

      return () => {
        socket.disconnect();
        setTypingUsers((prev) => Object.keys(prev).length > 0 ? {} : prev);
        setOnlineUsers((prev) => prev.length > 0 ? [] : prev);
        socketRef.current = null;
      };
    }

    // --- 2. SUPABASE REALTIME MODE ---
    if (!roomId || !userId) {
      channelRef.current = null;
      setTypingUsers((prev) => Object.keys(prev).length > 0 ? {} : prev);
      setOnlineUsers((prev) => prev.length > 0 ? [] : prev);
      return;
    }

    const channelName = `room_${roomId}`;
    const channel = supabase.channel(channelName, {
      config: {
        presence: {
          key: userId,
        },
      },
    });

    // Handle Broadcast Events (new message)
    channel.on('broadcast', { event: 'new-message' }, ({ payload }) => {
      onNewMessageRef.current(payload);
    });

    // Handle Broadcast Events (typing indicator)
    channel.on('broadcast', { event: 'typing' }, ({ payload }) => {
      const { senderId, senderName, isTyping } = payload;
      if (senderId === userId) return;

      setTypingUsers((prev) => {
        const next = { ...prev };
        if (isTyping) {
          next[senderId] = senderName;
        } else {
          delete next[senderId];
        }
        return next;
      });
    });

    // Handle Presence Sync (online state)
    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState();
      const onlineIds = Object.keys(state);
      setOnlineUsers(onlineIds);
    });

    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await channel.track({
          online_at: new Date().toISOString(),
          userName: userName || 'Usuário',
        });
      }
    });

    channelRef.current = channel;

    return () => {
      setTypingUsers((prev) => Object.keys(prev).length > 0 ? {} : prev);
      setOnlineUsers((prev) => prev.length > 0 ? [] : prev);
      supabase.removeChannel(channel);
    };
  }, [roomId, userId, userName, isMockMode]);

  // Send typing status to other participants
  const sendTypingStatus = (isTyping: boolean) => {
    if (isMockMode) {
      if (socketRef.current && roomId && userId) {
        socketRef.current.emit('typing', {
          roomId,
          userId,
          userName: userName || 'Usuário',
          isTyping,
        });
      }
      return;
    }

    if (!channelRef.current || !userId) return;
    channelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: {
        senderId: userId,
        senderName: userName || 'Usuário',
        isTyping,
      },
    });
  };

  // Broadcast the created message to active clients
  const broadcastMessage = (message: any) => {
    if (isMockMode) {
      if (socketRef.current) {
        socketRef.current.emit('send_message', message);
      }
      return;
    }

    if (!channelRef.current) return;
    channelRef.current.send({
      type: 'broadcast',
      event: 'new-message',
      payload: message,
    });
  };

  return {
    typingUsers,
    onlineUsers,
    sendTypingStatus,
    broadcastMessage,
  };
}
