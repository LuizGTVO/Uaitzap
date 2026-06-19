'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { useRealtime } from '@/hooks/useRealtime';
import { apiFetch } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { 
  LogOut, 
  Search, 
  Send, 
  Paperclip, 
  Image as ImageIcon, 
  File as FileIcon, 
  ArrowLeft, 
  User as UserIcon, 
  MessageSquare,
  Plus
} from 'lucide-react';

interface UserProfile {
  id: string;
  name: string | null;
  email: string;
  avatarUrl: string | null;
}

interface RoomParticipant {
  roomId: string;
  userId: string;
  user: UserProfile;
}

interface LastMessage {
  id: string;
  content: string;
  type: string;
  createdAt: string;
}

interface Room {
  id: string;
  name: string | null;
  isGroup: boolean;
  createdAt: string;
  updatedAt: string;
  participants: RoomParticipant[];
  messages: LastMessage[];
}

interface Message {
  id: string;
  roomId: string;
  senderId: string;
  content: string;
  type: string;
  fileUrl: string | null;
  createdAt: string;
  sender: {
    id: string;
    name: string | null;
    avatarUrl: string | null;
  };
}

export default function ChatPage() {
  const router = useRouter();
  const { user, loading: authLoading, signOut } = useAuth();
  
  // App states
  const [rooms, setRooms] = useState<Room[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  
  // Forms & search
  const [inputText, setInputText] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [isNewChatOpen, setIsNewChatOpen] = useState(false);
  const [createGroupName, setCreateGroupName] = useState('');
  const [isGroupMode, setIsGroupMode] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  
  // Utility states
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isTypingLocal, setIsTypingLocal] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Redirect if unauthorized
  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/');
    }
  }, [user, authLoading, router]);

  // Fetch conversations and contacts list
  const loadRooms = async () => {
    if (!user) return;
    try {
      setLoadingRooms(true);
      const data = await apiFetch<Room[]>('/api/rooms');
      setRooms(data);
    } catch (err) {
      console.error('Failed to load rooms:', err);
    } finally {
      setLoadingRooms(false);
    }
  };

  const loadContacts = async () => {
    if (!user) return;
    try {
      const data = await apiFetch<UserProfile[]>('/api/users');
      setUsers(data);
    } catch (err) {
      console.error('Failed to load contacts:', err);
    }
  };

  useEffect(() => {
    if (user) {
      loadRooms();
      loadContacts();
    }
  }, [user]);

  // Fetch messages when active room changes
  useEffect(() => {
    if (!activeRoom) {
      setMessages([]);
      return;
    }

    const loadMessages = async () => {
      try {
        setLoadingMessages(true);
        const data = await apiFetch<Message[]>(`/api/rooms/${activeRoom.id}/messages`);
        setMessages(data);
        setTimeout(scrollToBottom, 50);
      } catch (err) {
        console.error('Failed to load messages:', err);
      } finally {
        setLoadingMessages(false);
      }
    };

    loadMessages();
  }, [activeRoom]);

  // Scroll helper
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // Append new incoming message
  const handleNewIncomingMessage = (newMessage: Message) => {
    // Only append if it belongs to the active room and is not already in the state
    setMessages((prev) => {
      if (prev.some((msg) => msg.id === newMessage.id)) return prev;
      return [...prev, newMessage];
    });

    // Update rooms list to show the latest message
    setRooms((prevRooms) => {
      const updated = prevRooms.map((r) => {
        if (r.id === newMessage.roomId) {
          return {
            ...r,
            messages: [{
              id: newMessage.id,
              content: newMessage.content,
              type: newMessage.type,
              createdAt: newMessage.createdAt
            }],
            updatedAt: newMessage.createdAt
          };
        }
        return r;
      });
      // Sort rooms so the most recently updated floats to the top
      return [...updated].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    });

    setTimeout(scrollToBottom, 50);
  };

  // Set up Realtime hook
  const { 
    typingUsers, 
    onlineUsers, 
    sendTypingStatus, 
    broadcastMessage 
  } = useRealtime(
    activeRoom?.id || null,
    user?.id || null,
    user?.user_metadata?.name || user?.email || 'Usuário',
    handleNewIncomingMessage
  );

  // Handle local typing indicator trigger
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInputText(e.target.value);

    if (!isTypingLocal) {
      setIsTypingLocal(true);
      sendTypingStatus(true);
    }

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    
    typingTimeoutRef.current = setTimeout(() => {
      setIsTypingLocal(false);
      sendTypingStatus(false);
    }, 2000);
  };

  // Send message handler
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !activeRoom || !user) return;

    const textToSend = inputText;
    setInputText('');
    setIsTypingLocal(false);
    sendTypingStatus(false);

    try {
      const savedMessage = await apiFetch<Message>(`/api/rooms/${activeRoom.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content: textToSend,
          type: 'text'
        })
      });

      // Update local state
      handleNewIncomingMessage(savedMessage);

      // Broadcast message to active channels
      broadcastMessage(savedMessage);
    } catch (err) {
      console.error('Error sending message:', err);
    }
  };

  // File Upload Handler (Supabase Storage)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeRoom || !user) return;

    setIsUploading(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random().toString(36).substring(2)}-${Date.now()}.${fileExt}`;
      const filePath = `${activeRoom.id}/${fileName}`;

      // Upload file directly to Supabase bucket 'uaitzap_attachments'
      // Note: Bucket must be configured as public or with read permissions in Supabase dashboard
      const { data, error } = await supabase.storage
        .from('uaitzap_attachments')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: false
        });

      if (error) {
        throw error;
      }

      // Get public Url
      const { data: { publicUrl } } = supabase.storage
        .from('uaitzap_attachments')
        .getPublicUrl(filePath);

      const isImage = file.type.startsWith('image/');

      const savedMessage = await apiFetch<Message>(`/api/rooms/${activeRoom.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content: file.name,
          type: isImage ? 'image' : 'file',
          fileUrl: publicUrl
        })
      });

      handleNewIncomingMessage(savedMessage);
      broadcastMessage(savedMessage);
    } catch (err) {
      console.error('File upload failed:', err);
      alert('Falha ao enviar arquivo. Verifique se o bucket "uaitzap_attachments" está criado no Supabase.');
    } finally {
      setIsUploading(false);
    }
  };

  // Start new conversation
  const startConversation = async (targetUser: UserProfile) => {
    setIsNewChatOpen(false);
    try {
      const room = await apiFetch<Room>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          isGroup: false,
          participantIds: [targetUser.id]
        })
      });

      // Update rooms list and select active room
      setRooms((prev) => {
        if (prev.some((r) => r.id === room.id)) return prev;
        return [room, ...prev];
      });
      setActiveRoom(room);
    } catch (err) {
      console.error('Error starting conversation:', err);
    }
  };

  // Create group chat
  const handleCreateGroup = async () => {
    if (!createGroupName.trim() || selectedUserIds.length === 0) return;
    setIsNewChatOpen(false);

    try {
      const room = await apiFetch<Room>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          name: createGroupName,
          isGroup: true,
          participantIds: selectedUserIds
        })
      });

      setRooms((prev) => [room, ...prev]);
      setActiveRoom(room);
      
      // Clean up states
      setCreateGroupName('');
      setSelectedUserIds([]);
      setIsGroupMode(false);
    } catch (err) {
      console.error('Error creating group:', err);
    }
  };

  const toggleSelectUserForGroup = (userId: string) => {
    setSelectedUserIds((prev) => 
      prev.includes(userId) 
        ? prev.filter((id) => id !== userId) 
        : [...prev, userId]
    );
  };

  // Extract display information for a chat room
  const getRoomMeta = (room: Room) => {
    if (room.isGroup) {
      return {
        name: room.name || 'Grupo sem nome',
        avatarUrl: null,
        participantsCount: room.participants.length
      };
    }

    const otherParticipant = room.participants.find((p) => p.userId !== user?.id);
    return {
      name: otherParticipant?.user.name || otherParticipant?.user.email || 'Usuário Desconhecido',
      avatarUrl: otherParticipant?.user.avatarUrl || null,
      participantsCount: 2
    };
  };

  // Filtered contacts list
  const filteredUsers = users.filter((u) => 
    (u.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    u.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Filtered rooms list
  const filteredRooms = rooms.filter((r) => {
    const meta = getRoomMeta(r);
    return meta.name.toLowerCase().includes(searchTerm.toLowerCase());
  });

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent mx-auto"></div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-zinc-100 font-sans text-zinc-900 overflow-hidden dark:bg-zinc-950 dark:text-zinc-50">
      
      {/* 1. SIDEBAR (Chat list) */}
      <div className={`
        ${activeRoom ? 'hidden md:flex' : 'flex'} 
        w-full md:w-[350px] flex-col border-r border-zinc-200 bg-white dark:bg-zinc-900 dark:border-zinc-800
      `}>
        {/* Profile header */}
        <div className="flex items-center justify-between border-b border-zinc-150 p-4 bg-zinc-50 dark:bg-zinc-900 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 font-bold text-sm dark:bg-emerald-900/30 dark:text-emerald-400">
              {user?.user_metadata?.name?.[0]?.toUpperCase() || user?.email?.[0]?.toUpperCase() || 'U'}
            </div>
            <span className="text-sm font-semibold truncate max-w-[150px]">
              {user?.user_metadata?.name || user?.email?.split('@')[0]}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button 
              onClick={() => setIsNewChatOpen(true)}
              title="Nova conversa"
              className="p-1.5 hover:bg-zinc-200 rounded-md transition-colors dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400"
            >
              <Plus className="h-5 w-5" />
            </button>
            <button 
              onClick={signOut}
              title="Sair"
              className="p-1.5 hover:bg-zinc-200 rounded-md transition-colors dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Search bar */}
        <div className="p-3 border-b border-zinc-100 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <div className="relative flex items-center">
            <Search className="absolute left-3 h-4 w-4 text-zinc-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Pesquisar ou começar nova conversa..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-zinc-50 border border-zinc-200 rounded-md pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:border-emerald-600 dark:bg-zinc-800 dark:border-zinc-700"
            />
          </div>
        </div>

        {/* Rooms Listing */}
        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/50">
          {loadingRooms ? (
            <div className="flex flex-col items-center justify-center h-40">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent"></div>
            </div>
          ) : filteredRooms.length === 0 ? (
            <div className="text-center text-sm text-zinc-500 py-12 dark:text-zinc-400">
              Nenhuma conversa encontrada
            </div>
          ) : (
            filteredRooms.map((room) => {
              const meta = getRoomMeta(room);
              const isActive = activeRoom?.id === room.id;
              const lastMsg = room.messages[0];

              return (
                <button
                  key={room.id}
                  onClick={() => setActiveRoom(room)}
                  className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/40 ${isActive ? 'bg-zinc-100 dark:bg-zinc-800' : ''}`}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-zinc-600 font-bold dark:bg-zinc-800 dark:text-zinc-400">
                    {room.isGroup ? (
                      <MessageSquare className="h-5 w-5" />
                    ) : (
                      meta.name[0].toUpperCase()
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-baseline mb-0.5">
                      <span className="font-semibold text-sm truncate">{meta.name}</span>
                      {lastMsg && (
                        <span className="text-[10px] text-zinc-400 whitespace-nowrap">
                          {new Date(lastMsg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {lastMsg ? (
                        lastMsg.type === 'image' ? '📷 Foto' :
                        lastMsg.type === 'file' ? '📂 Arquivo' :
                        lastMsg.content
                      ) : (
                        <span className="italic">Nenhuma mensagem</span>
                      )}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* 2. CHAT WINDOW (Active Chat) */}
      <div className={`
        ${!activeRoom ? 'hidden md:flex' : 'flex'} 
        flex-1 flex-col h-full bg-zinc-50 dark:bg-zinc-950
      `}>
        {activeRoom ? (
          <>
            {/* Active chat header */}
            <div className="flex items-center justify-between border-b border-zinc-200 p-4 bg-white dark:bg-zinc-900 dark:border-zinc-800 shadow-sm z-10 shrink-0">
              <div className="flex items-center gap-3">
                <button 
                  onClick={() => setActiveRoom(null)}
                  className="p-1 md:hidden hover:bg-zinc-100 rounded-md dark:hover:bg-zinc-800"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-850 font-bold dark:bg-emerald-950 dark:text-emerald-400">
                  {activeRoom.isGroup ? <MessageSquare className="h-5 w-5" /> : getRoomMeta(activeRoom).name[0].toUpperCase()}
                </div>
                <div>
                  <h2 className="text-sm font-bold truncate max-w-[200px] md:max-w-xs">
                    {getRoomMeta(activeRoom).name}
                  </h2>
                  <p className="text-[11px] text-zinc-400 truncate max-w-[200px]">
                    {activeRoom.isGroup 
                      ? `${getRoomMeta(activeRoom).participantsCount} participantes`
                      : onlineUsers.includes(activeRoom.participants.find(p => p.userId !== user?.id)?.userId || '')
                        ? <span className="text-emerald-500 font-medium">online</span>
                        : 'offline'
                    }
                  </p>
                </div>
              </div>
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-zinc-50 dark:bg-zinc-950">
              {loadingMessages ? (
                <div className="flex items-center justify-center h-full">
                  <div className="h-6 w-6 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent"></div>
                </div>
              ) : (
                <>
                  {messages.map((message) => {
                    const isOwn = message.senderId === user?.id;
                    return (
                      <div 
                        key={message.id}
                        className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}
                      >
                        <div className={`
                          max-w-[70%] rounded-lg px-3 py-2 text-sm border shadow-sm
                          ${isOwn 
                            ? 'bg-emerald-550 border-emerald-500 text-white dark:bg-emerald-600 dark:border-emerald-700' 
                            : 'bg-white border-zinc-200 text-zinc-800 dark:bg-zinc-900 dark:border-zinc-800 dark:text-zinc-100'}
                        `}>
                          {!isOwn && activeRoom.isGroup && (
                            <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mb-1">
                              {message.sender.name || 'Usuário'}
                            </p>
                          )}
                          
                          {/* Text Type */}
                          {message.type === 'text' && (
                            <p className="whitespace-pre-wrap break-words">{message.content}</p>
                          )}

                          {/* Image Type */}
                          {message.type === 'image' && message.fileUrl && (
                            <div className="space-y-1">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img 
                                src={message.fileUrl} 
                                alt={message.content} 
                                className="max-h-60 rounded-md object-contain border border-zinc-100 dark:border-zinc-800 max-w-full"
                              />
                              <p className="text-xs opacity-75">{message.content}</p>
                            </div>
                          )}

                          {/* File Type */}
                          {message.type === 'file' && message.fileUrl && (
                            <a 
                              href={message.fileUrl} 
                              target="_blank" 
                              rel="noopener noreferrer"
                              className="flex items-center gap-2 underline text-xs font-medium"
                            >
                              <FileIcon className="h-4 w-4 shrink-0" />
                              <span className="truncate max-w-[150px]">{message.content}</span>
                            </a>
                          )}

                          <span className={`block text-[9px] mt-1 text-right leading-none ${isOwn ? 'text-emerald-200' : 'text-zinc-400'}`}>
                            {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </>
              )}
            </div>

            {/* Typing Indicator */}
            {Object.keys(typingUsers).length > 0 && (
              <div className="px-4 py-1.5 text-xs text-zinc-400 italic bg-zinc-50 dark:bg-zinc-950 shrink-0">
                {Object.values(typingUsers).join(', ')} está digitando...
              </div>
            )}

            {/* Input Message Area */}
            <div className="p-3 border-t border-zinc-200 bg-white dark:bg-zinc-900 dark:border-zinc-800 shrink-0 z-10">
              <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  className="hidden"
                  accept="image/*,application/pdf,text/*"
                />
                
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                  title="Anexar arquivo"
                  className="p-2 hover:bg-zinc-100 rounded-md transition-colors text-zinc-500 dark:hover:bg-zinc-800 dark:text-zinc-400 disabled:opacity-50"
                >
                  <Paperclip className="h-5 w-5" />
                </button>

                <input
                  type="text"
                  placeholder={isUploading ? 'Enviando arquivo...' : 'Digite uma mensagem...'}
                  value={inputText}
                  onChange={handleInputChange}
                  disabled={isUploading}
                  className="flex-1 bg-zinc-100 border border-zinc-250 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-emerald-600 dark:bg-zinc-800 dark:border-zinc-700 disabled:opacity-50"
                />

                <button
                  type="submit"
                  disabled={!inputText.trim() || isUploading}
                  className="p-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md transition-colors disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-zinc-400 p-8 dark:text-zinc-500">
            <MessageSquare className="h-12 w-12 text-zinc-300 mb-3 dark:text-zinc-700" />
            <p className="text-sm font-medium">Selecione uma conversa para começar a digitar</p>
          </div>
        )}
      </div>

      {/* 3. NEW CHAT / GROUP CREATION OVERLAY */}
      {isNewChatOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white border border-zinc-200 rounded-lg max-w-md w-full p-6 dark:bg-zinc-900 dark:border-zinc-800 shadow-xl max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-center mb-4 pb-2 border-b border-zinc-100 dark:border-zinc-800">
              <h3 className="font-bold text-base">Nova Conversa</h3>
              <button 
                onClick={() => {
                  setIsNewChatOpen(false);
                  setIsGroupMode(false);
                  setSelectedUserIds([]);
                  setCreateGroupName('');
                }}
                className="text-xs font-semibold text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
              >
                Fechar
              </button>
            </div>

            {/* Mode Toggle tabs */}
            <div className="flex border border-zinc-200 rounded-md mb-4 dark:border-zinc-700 overflow-hidden text-sm">
              <button
                type="button"
                onClick={() => {
                  setIsGroupMode(false);
                  setSelectedUserIds([]);
                }}
                className={`flex-1 py-1.5 font-medium text-center ${!isGroupMode ? 'bg-zinc-100 dark:bg-zinc-800 text-emerald-600' : 'bg-white dark:bg-zinc-900'}`}
              >
                Conversa Individual
              </button>
              <button
                type="button"
                onClick={() => setIsGroupMode(true)}
                className={`flex-1 py-1.5 font-medium text-center ${isGroupMode ? 'bg-zinc-100 dark:bg-zinc-800 text-emerald-600' : 'bg-white dark:bg-zinc-900'}`}
              >
                Novo Grupo
              </button>
            </div>

            {/* Search contacts inside modal */}
            <div className="relative flex items-center mb-4 shrink-0">
              <Search className="absolute left-3 h-4 w-4 text-zinc-400 pointer-events-none" />
              <input
                type="text"
                placeholder="Pesquisar contatos..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full bg-zinc-50 border border-zinc-200 rounded-md pl-9 pr-3 py-1.5 text-sm focus:outline-none focus:border-emerald-600 dark:bg-zinc-800 dark:border-zinc-700"
              />
            </div>

            {/* Group creation config */}
            {isGroupMode && (
              <div className="mb-4 space-y-2 border border-zinc-200 p-3 rounded-md dark:border-zinc-800 shrink-0">
                <div>
                  <label className="block text-xs font-bold text-zinc-500 uppercase mb-1">Nome do Grupo</label>
                  <input
                    type="text"
                    placeholder="Nome para o grupo..."
                    value={createGroupName}
                    onChange={(e) => setCreateGroupName(e.target.value)}
                    className="w-full border border-zinc-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:border-emerald-600 dark:border-zinc-700 dark:bg-zinc-800"
                  />
                </div>
                <div className="text-xs text-zinc-500 font-medium">
                  Selecionados: {selectedUserIds.length} contatos
                </div>
              </div>
            )}

            {/* Contacts list */}
            <div className="flex-1 overflow-y-auto space-y-1 pr-1">
              {filteredUsers.length === 0 ? (
                <div className="text-center text-sm text-zinc-400 py-8">Nenhum contato encontrado</div>
              ) : (
                filteredUsers.map((contact) => {
                  const isSelected = selectedUserIds.includes(contact.id);
                  return (
                    <button
                      key={contact.id}
                      onClick={() => {
                        if (isGroupMode) {
                          toggleSelectUserForGroup(contact.id);
                        } else {
                          startConversation(contact);
                        }
                      }}
                      className={`
                        w-full text-left p-2.5 rounded-md flex items-center justify-between transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60
                        ${isSelected && isGroupMode ? 'bg-emerald-50 dark:bg-emerald-950/20' : ''}
                      `}
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200 text-zinc-600 font-bold text-sm dark:bg-zinc-800 dark:text-zinc-400">
                          {contact.name?.[0].toUpperCase() || contact.email[0].toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-semibold truncate max-w-[200px]">{contact.name || contact.email.split('@')[0]}</p>
                          <p className="text-[10px] text-zinc-400 truncate max-w-[200px]">{contact.email}</p>
                        </div>
                      </div>
                      
                      {isGroupMode && (
                        <div className={`h-4.5 w-4.5 border rounded-sm flex items-center justify-center shrink-0 ${isSelected ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-zinc-300 dark:border-zinc-700'}`}>
                          {isSelected && <span className="text-[10px] font-bold">✓</span>}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Group submit action */}
            {isGroupMode && (
              <div className="mt-4 pt-3 border-t border-zinc-150 dark:border-zinc-800 shrink-0">
                <button
                  onClick={handleCreateGroup}
                  disabled={!createGroupName.trim() || selectedUserIds.length === 0}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold py-2 rounded-md transition-colors disabled:opacity-50"
                >
                  Criar Grupo
                </button>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
