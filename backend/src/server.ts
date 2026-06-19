import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { prisma } from './lib/prisma.js';
import { authMiddleware, AuthenticatedRequest } from './middleware/auth.js';

dotenv.config();

const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  }
});

const PORT = process.env.PORT || 4000;

// Keep track of active socket connections for local presence sync
const roomUsers = new Map<string, Set<string>>();
const socketUsers = new Map<string, { roomId: string; userId: string }>();

io.on('connection', (socket) => {
  console.log('WS Client connected:', socket.id);

  socket.on('join_room', ({ roomId, userId, userName }) => {
    if (!roomId || !userId) return;
    socket.join(roomId);

    if (!roomUsers.has(roomId)) {
      roomUsers.set(roomId, new Set());
    }
    roomUsers.get(roomId)!.add(userId);
    socketUsers.set(socket.id, { roomId, userId });

    // Sync active presence inside this room
    io.to(roomId).emit('presence_sync', Array.from(roomUsers.get(roomId)!));
    console.log(`WS User ${userName} joined room ${roomId}`);
  });

  socket.on('typing', ({ roomId, userId, userName, isTyping }) => {
    if (!roomId) return;
    socket.to(roomId).emit('typing', { senderId: userId, senderName: userName, isTyping });
  });

  socket.on('send_message', (message) => {
    if (!message || !message.roomId) return;
    socket.to(message.roomId).emit('new_message', message);
  });

  socket.on('disconnect', () => {
    const userMeta = socketUsers.get(socket.id);
    if (userMeta) {
      const { roomId, userId } = userMeta;
      const usersInRoom = roomUsers.get(roomId);
      if (usersInRoom) {
        usersInRoom.delete(userId);
        if (usersInRoom.size === 0) {
          roomUsers.delete(roomId);
        } else {
          io.to(roomId).emit('presence_sync', Array.from(usersInRoom));
        }
      }
      socketUsers.delete(socket.id);
    }
    console.log('WS Client disconnected:', socket.id);
  });
});

app.use(cors({
  origin: '*', // In production, customize this to your Vercel URL
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());

// Public health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Protect all /api endpoints
app.use('/api', authMiddleware as express.RequestHandler);

/**
 * GET /api/users
 * Returns a list of all other users to start conversations with
 */
app.get('/api/users', async (req: AuthenticatedRequest, res) => {
  const currentUserId = req.user?.id;
  if (!currentUserId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const users = await prisma.user.findMany({
      where: {
        id: { not: currentUserId }
      },
      orderBy: {
        name: 'asc'
      }
    });
    res.json(users);
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

/**
 * GET /api/rooms
 * List all chat rooms the current user participates in
 */
app.get('/api/rooms', async (req: AuthenticatedRequest, res) => {
  const currentUserId = req.user?.id;
  if (!currentUserId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const rooms = await prisma.room.findMany({
      where: {
        participants: {
          some: {
            userId: currentUserId
          }
        }
      },
      include: {
        participants: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                avatarUrl: true
              }
            }
          }
        },
        messages: {
          orderBy: {
            createdAt: 'desc'
          },
          take: 1
        }
      },
      orderBy: {
        updatedAt: 'desc'
      }
    });

    res.json(rooms);
  } catch (error) {
    console.error('Error fetching rooms:', error);
    res.status(500).json({ error: 'Failed to fetch rooms' });
  }
});

/**
 * POST /api/rooms
 * Create a new room (either 1-on-1 DM or group chat)
 */
app.post('/api/rooms', async (req: AuthenticatedRequest, res) => {
  const currentUserId = req.user?.id;
  if (!currentUserId) return res.status(401).json({ error: 'Unauthorized' });

  const { name, isGroup, participantIds } = req.body;

  if (!participantIds || !Array.isArray(participantIds) || participantIds.length === 0) {
    return res.status(400).json({ error: 'At least one participantId is required' });
  }

  try {
    // 1-on-1 Chat Check
    if (!isGroup && participantIds.length === 1) {
      const targetUserId = participantIds[0];

      // Find existing 1-on-1 room between current user and target user
      const existingRooms = await prisma.room.findMany({
        where: {
          isGroup: false,
          participants: {
            some: {
              userId: currentUserId
            }
          }
        },
        include: {
          participants: true
        }
      });

      const existingDM = existingRooms.find(room => 
        room.participants.length === 2 && 
        room.participants.some(p => p.userId === targetUserId)
      );

      if (existingDM) {
        // Fetch the full room with participants and return it
        const fullRoom = await prisma.room.findUnique({
          where: { id: existingDM.id },
          include: {
            participants: {
              include: {
                user: true
              }
            },
            messages: {
              orderBy: { createdAt: 'desc' },
              take: 1
            }
          }
        });
        return res.json(fullRoom);
      }
    }

    // Include the current user in the participant list
    const allParticipantIds = Array.from(new Set([...participantIds, currentUserId]));

    // Check if all participants exist in public.users.
    // In rare cases where auth trigger is lagging or has not run, ensure current user exists.
    const existingUsers = await prisma.user.findMany({
      where: { id: { in: allParticipantIds } }
    });
    
    const existingUserIds = existingUsers.map(u => u.id);
    if (!existingUserIds.includes(currentUserId)) {
      // Lazy insert current user details as fallback if trigger didn't fire yet
      await prisma.user.create({
        data: {
          id: currentUserId,
          email: req.user?.email || 'unknown@example.com',
          name: (req.user?.email || 'user').split('@')[0]
        }
      });
      existingUserIds.push(currentUserId);
    }

    const validParticipants = allParticipantIds.filter(id => existingUserIds.includes(id));

    // Create the room and connect participants
    const room = await prisma.room.create({
      data: {
        name: isGroup ? name || 'Novo Grupo' : null,
        isGroup: !!isGroup,
        participants: {
          create: validParticipants.map(userId => ({
            userId
          }))
        }
      },
      include: {
        participants: {
          include: {
            user: true
          }
        },
        messages: true
      }
    });

    res.status(201).json(room);
  } catch (error) {
    console.error('Error creating room:', error);
    res.status(500).json({ error: 'Failed to create room' });
  }
});

/**
 * GET /api/rooms/:roomId/messages
 * Get chat history for a specific room (supports cursors for infinite scroll)
 */
app.get('/api/rooms/:roomId/messages', async (req: AuthenticatedRequest, res) => {
  const currentUserId = req.user?.id;
  const { roomId } = req.params;
  const { limit = '50', cursor } = req.query;

  if (!currentUserId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    // Verify current user is a participant of the room
    const isParticipant = await prisma.roomParticipant.findUnique({
      where: {
        roomId_userId: {
          roomId,
          userId: currentUserId
        }
      }
    });

    if (!isParticipant) {
      return res.status(403).json({ error: 'You are not a participant of this chat room' });
    }

    const take = parseInt(limit as string, 10);
    const queryOptions: any = {
      where: { roomId },
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            avatarUrl: true
          }
        }
      }
    };

    if (cursor) {
      queryOptions.cursor = { id: cursor as string };
      queryOptions.skip = 1; // Skip the cursor message itself
    }

    const messages = await prisma.message.findMany(queryOptions);

    // Return messages in chronological order for the client
    res.json(messages.reverse());
  } catch (error) {
    console.error('Error fetching messages:', error);
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

/**
 * POST /api/rooms/:roomId/messages
 * Send a new message in a room
 */
app.post('/api/rooms/:roomId/messages', async (req: AuthenticatedRequest, res) => {
  const currentUserId = req.user?.id;
  const { roomId } = req.params;
  const { content, type = 'text', fileUrl } = req.body;

  if (!currentUserId) return res.status(401).json({ error: 'Unauthorized' });
  if (!content && !fileUrl) {
    return res.status(400).json({ error: 'Message content or attachment is required' });
  }

  try {
    // Verify user is a participant
    const isParticipant = await prisma.roomParticipant.findUnique({
      where: {
        roomId_userId: {
          roomId,
          userId: currentUserId
        }
      }
    });

    if (!isParticipant) {
      return res.status(403).json({ error: 'You cannot send messages to this room' });
    }

    // Save message via Prisma
    const message = await prisma.message.create({
      data: {
        roomId,
        senderId: currentUserId,
        content: content || '',
        type,
        fileUrl
      },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            avatarUrl: true
          }
        }
      }
    });

    // Update the room's updatedAt timestamp to float it to the top of active chats list
    await prisma.room.update({
      where: { id: roomId },
      data: { updatedAt: new Date() }
    });

    res.status(201).json(message);
  } catch (error) {
    console.error('Error creating message:', error);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

server.listen(PORT, () => {
  console.log(`Uaitzap Backend server running on http://localhost:${PORT}`);
});
