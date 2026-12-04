export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname.startsWith('/api/')) {
            const id = env.LOBBY.idFromName('global');
            return env.LOBBY.get(id).fetch(request);
        }

        const response = await env.ASSETS.fetch(request);
        if (response.status === 404 && !url.pathname.includes('.')) {
            return env.ASSETS.fetch(new Request(new URL('/index.html', request.url)));
        }
        return response;
    }
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function normalizeBoardSize(value) {
    const size = Math.floor(Number(value));
    if (!Number.isFinite(size) || size < 3) {
        return 3;
    }
    return size > 6 ? 6 : size;
}

export class LobbyRoom {
    constructor(state, env) {
        this.state = state;
        this.env = env;
        this.cache = null;
    }

    async load() {
        if (!this.cache) {
            const stored = (await this.state.storage.get('state')) || {};
            this.cache = {
                users: stored.users && typeof stored.users === 'object' ? stored.users : {},
                invites: stored.invites && typeof stored.invites === 'object' ? stored.invites : {},
                rooms: stored.rooms && typeof stored.rooms === 'object' ? stored.rooms : {},
                codes: stored.codes && typeof stored.codes === 'object' ? stored.codes : {}
            };
        }
        const changed = this.pruneState();
        if (changed) {
            await this.save();
        }
        return this.cache;
    }

    async save() {
        await this.state.storage.put('state', this.cache);
    }

    touchUser(clientId) {
        const user = this.cache.users[clientId];
        if (user) {
            user.lastSeen = Date.now();
        }
    }

    cleanupRoomReferences(room) {
        delete this.cache.rooms[room.id];
        if (room.code) {
            delete this.cache.codes[room.code];
        }
        for (const participantId of Object.values(room.players)) {
            const participant = participantId ? this.cache.users[participantId] : null;
            if (participant && participant.roomId === room.id) {
                participant.roomId = null;
            }
        }
    }

    pruneState() {
        const now = Date.now();
        const staleCutoff = now - 45000;
        let changed = false;

        for (const [clientId, user] of Object.entries(this.cache.users)) {
            if (!user || typeof user !== 'object' || !(user.lastSeen >= staleCutoff)) {
                delete this.cache.users[clientId];
                changed = true;
            }
        }

        for (const [inviteId, invite] of Object.entries(this.cache.invites)) {
            if (!invite || typeof invite !== 'object' || invite.status !== 'pending' || invite.createdAt < now - 15 * 60 * 1000) {
                delete this.cache.invites[inviteId];
                changed = true;
            }
        }

        for (const [roomId, room] of Object.entries(this.cache.rooms)) {
            // Legacy rooms from older deploys (e.g. the 'lobby'/participants format)
            // have no players object and are unusable by the current game logic.
            if (!room || typeof room !== 'object' || !room.players || typeof room.players !== 'object') {
                if (room && room.code) {
                    delete this.cache.codes[room.code];
                }
                delete this.cache.rooms[roomId];
                changed = true;
                continue;
            }

            const referencedIds = Object.values(room.players).filter(Boolean);
            const anyAlive = referencedIds.some((id) => {
                const user = this.cache.users[id];
                return user && user.lastSeen >= staleCutoff;
            });
            if (!anyAlive) {
                this.cleanupRoomReferences(room);
                changed = true;
            }
        }

        return changed;
    }

    makeCode() {
        const bytes = new Uint8Array(8);
        let code = '';
        do {
            code = '';
            crypto.getRandomValues(bytes);
            for (const byte of bytes) {
                code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
            }
        } while (this.cache.codes[code]);
        return code;
    }

    getBoardConfig(boardSize) {
        const size = normalizeBoardSize(boardSize);
        const winningLength = size === 3 ? 3 : size === 6 ? 5 : 4;
        return { boardSize: size, winningLength };
    }

    createRoom({ boardSize, ownerClientId, opponentClientId = null, code = null, source = 'code' }) {
        const roomId = crypto.randomUUID();
        const roomCode = source === 'code' ? (code || this.makeCode()) : null;
        const { boardSize: resolvedSize, winningLength } = this.getBoardConfig(boardSize);
        const room = {
            id: roomId,
            code: roomCode,
            source,
            boardSize: resolvedSize,
            winningLength,
            board: Array(resolvedSize * resolvedSize).fill(''),
            currentPlayer: 'X',
            currentTurnClientId: ownerClientId,
            players: {
                X: ownerClientId,
                O: opponentClientId
            },
            playerNames: {},
            status: opponentClientId ? 'active' : 'waiting',
            winner: null,
            leftBy: null,
            leftByName: null,
            createdAt: Date.now(),
            updatedAt: Date.now()
        };

        this.cache.rooms[roomId] = room;
        if (roomCode) {
            this.cache.codes[roomCode] = roomId;
        }
        return room;
    }

    getUser(clientId) {
        return this.cache.users[clientId] || null;
    }

    getRoom(roomId) {
        return this.cache.rooms[roomId] || null;
    }

    getPlayerRole(room, clientId) {
        if (room.players.X === clientId) return 'X';
        if (room.players.O === clientId) return 'O';
        return null;
    }

    checkWinner(board, boardSize, winningLength, player) {
        for (let i = 0; i < boardSize; i++) {
            for (let j = 0; j <= boardSize - winningLength; j++) {
                let count = 0;
                for (let k = 0; k < winningLength; k++) {
                    if (board[i * boardSize + j + k] === player) {
                        count++;
                    } else {
                        break;
                    }
                }
                if (count === winningLength) {
                    return true;
                }
            }
        }

        for (let j = 0; j < boardSize; j++) {
            for (let i = 0; i <= boardSize - winningLength; i++) {
                let count = 0;
                for (let k = 0; k < winningLength; k++) {
                    if (board[(i + k) * boardSize + j] === player) {
                        count++;
                    } else {
                        break;
                    }
                }
                if (count === winningLength) {
                    return true;
                }
            }
        }

        for (let i = 0; i <= boardSize - winningLength; i++) {
            for (let j = 0; j <= boardSize - winningLength; j++) {
                let count = 0;
                for (let k = 0; k < winningLength; k++) {
                    if (board[(i + k) * boardSize + j + k] === player) {
                        count++;
                    } else {
                        break;
                    }
                }
                if (count === winningLength) {
                    return true;
                }
            }
        }

        for (let i = 0; i <= boardSize - winningLength; i++) {
            for (let j = boardSize - 1; j >= winningLength - 1; j--) {
                let count = 0;
                for (let k = 0; k < winningLength; k++) {
                    if (board[(i + k) * boardSize + j - k] === player) {
                        count++;
                    } else {
                        break;
                    }
                }
                if (count === winningLength) {
                    return true;
                }
            }
        }

        return false;
    }

    buildStatePayload(room, clientId) {
        const role = this.getPlayerRole(room, clientId);
        return {
            roomId: room.id,
            code: room.code,
            boardSize: room.boardSize,
            winningLength: room.winningLength,
            board: room.board,
            currentPlayer: room.currentPlayer,
            currentTurnClientId: room.currentTurnClientId,
            status: room.status,
            winner: room.winner,
            leftBy: room.leftBy || null,
            leftByName: room.leftByName || null,
            players: room.players,
            playerNames: room.playerNames,
            yourRole: role,
            source: room.source
        };
    }

    json(data, init = {}) {
        return new Response(JSON.stringify(data), {
            headers: {
                'Content-Type': 'application/json;charset=UTF-8',
                'Cache-Control': 'no-store'
            },
            ...init
        });
    }

    error(message, status = 400) {
        return this.json({ error: message }, { status });
    }

    async fetch(request) {
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204 });
        }

        const url = new URL(request.url);
        const state = await this.load();

        if (url.pathname === '/api/register' && request.method === 'POST') {
            return this.register(request, state);
        }

        if (url.pathname === '/api/heartbeat' && request.method === 'POST') {
            return this.heartbeat(request, state);
        }

        if (url.pathname === '/api/state' && request.method === 'GET') {
            return this.stateSnapshot(url, state);
        }

        if (url.pathname === '/api/invite' && request.method === 'POST') {
            return this.createInvite(request, state);
        }

        if (url.pathname === '/api/invite/respond' && request.method === 'POST') {
            return this.respondToInvite(request, state);
        }

        if (url.pathname === '/api/room/create' && request.method === 'POST') {
            return this.createRoomFromCode(request, state);
        }

        if (url.pathname === '/api/room/join' && request.method === 'POST') {
            return this.joinRoomByCode(request, state);
        }

        if (url.pathname === '/api/room' && request.method === 'GET') {
            this.touchUser(url.searchParams.get('clientId'));
            return this.getRoomState(url, state);
        }

        if (url.pathname === '/api/room/move' && request.method === 'POST') {
            return this.applyMove(request, state);
        }

        if (url.pathname === '/api/room/reset' && request.method === 'POST') {
            return this.resetRoom(request, state);
        }

        if (url.pathname === '/api/room/leave' && request.method === 'POST') {
            return this.leaveRoom(request, state);
        }

        return this.error('Not found', 404);
    }

    async parseJson(request) {
        try {
            return await request.json();
        } catch {
            return null;
        }
    }

    async register(request, state) {
        const body = await this.parseJson(request);
        const clientId = body?.clientId;
        const username = String(body?.username || '').trim();
        const boardSize = normalizeBoardSize(body?.boardSize);

        if (!clientId || !username) {
            return this.error('Username and client ID are required.', 422);
        }

        const current = state.users[clientId];
        const normalized = username.toLowerCase();

        for (const [otherClientId, user] of Object.entries(state.users)) {
            if (otherClientId !== clientId && user.username.toLowerCase() === normalized) {
                return this.error('That username is already in use.', 409);
            }
        }

        if (current && current.username !== username) {
            current.username = username;
        }

        state.users[clientId] = {
            username,
            lastSeen: Date.now(),
            boardSize,
            roomId: current?.roomId || null
        };

        await this.save();
        return this.json({ ok: true });
    }

    async heartbeat(request, state) {
        const body = await this.parseJson(request);
        const clientId = body?.clientId;
        if (!clientId || !state.users[clientId]) {
            return this.error('Unknown client.', 404);
        }

        state.users[clientId].lastSeen = Date.now();
        await this.save();
        return this.json({ ok: true });
    }

    async stateSnapshot(url, state) {
        const clientId = url.searchParams.get('clientId');
        if (!clientId || !state.users[clientId]) {
            return this.error('Unknown client.', 404);
        }

        const currentUser = state.users[clientId];
        const users = Object.entries(state.users)
            .filter(([otherClientId]) => otherClientId !== clientId)
            .map(([otherClientId, user]) => ({
                clientId: otherClientId,
                username: user.username,
                roomLabel: user.roomId ? 'In match' : '',
                boardSize: normalizeBoardSize(user.boardSize)
            }))
            .sort((left, right) => left.username.localeCompare(right.username));

        const incomingInvites = Object.values(state.invites)
            .filter((invite) => invite.toClientId === clientId && invite.status === 'pending')
            .sort((left, right) => right.createdAt - left.createdAt);

        const outgoingInvites = Object.values(state.invites)
            .filter((invite) => invite.fromClientId === clientId && invite.status === 'pending')
            .sort((left, right) => right.createdAt - left.createdAt);

        let activeRoomId = currentUser.roomId || null;
        const activeRoom = activeRoomId ? this.getRoom(activeRoomId) : null;
        if (activeRoomId && !activeRoom) {
            currentUser.roomId = null;
            activeRoomId = null;
        }

        return this.json({
            users,
            incomingInvites,
            outgoingInvites,
            activeRoomId,
            activeRoom: activeRoom ? this.buildStatePayload(activeRoom, clientId) : null,
            defaultBoardSize: normalizeBoardSize(currentUser.boardSize)
        });
    }

    async createInvite(request, state) {
        const body = await this.parseJson(request);
        const fromClientId = body?.fromClientId;
        const toClientId = body?.toClientId;
        const boardSize = normalizeBoardSize(body?.boardSize);

        if (!fromClientId || !toClientId) {
            return this.error('Both players are required.', 422);
        }

        if (fromClientId === toClientId) {
            return this.error('You cannot invite yourself.', 422);
        }

        const fromUser = state.users[fromClientId];
        const toUser = state.users[toClientId];
        if (!fromUser || !toUser) {
            return this.error('One of the players is no longer online.', 404);
        }

        if (fromUser.roomId) {
            return this.error('You are already in a match.', 409);
        }

        if (toUser.roomId) {
            return this.error(`${toUser.username} is already in a match.`, 409);
        }

        const inviteId = crypto.randomUUID();
        state.invites[inviteId] = {
            id: inviteId,
            fromClientId,
            fromUsername: fromUser.username,
            toClientId,
            toUsername: toUser.username,
            boardSize,
            status: 'pending',
            createdAt: Date.now()
        };

        await this.save();
        return this.json({ ok: true, inviteId, toUsername: toUser.username });
    }

    async respondToInvite(request, state) {
        const body = await this.parseJson(request);
        const clientId = body?.clientId;
        const inviteId = body?.inviteId;
        const accept = Boolean(body?.accept);

        const invite = state.invites[inviteId];
        if (!invite || invite.toClientId !== clientId) {
            return this.error('Invite not found.', 404);
        }

        if (invite.status !== 'pending') {
            return this.error('That invite is no longer pending.', 409);
        }

        if (!accept) {
            invite.status = 'declined';
            await this.save();
            return this.json({ ok: true });
        }

        const inviter = state.users[invite.fromClientId];
        const invitee = state.users[invite.toClientId];
        if (!inviter || !invitee) {
            return this.error('One of the players is no longer online.', 404);
        }

        if (inviter.roomId || invitee.roomId) {
            return this.error('One of the players is already in a match.', 409);
        }

        invite.status = 'accepted';

        const room = this.createRoom({
            boardSize: invite.boardSize,
            ownerClientId: invite.fromClientId,
            opponentClientId: invite.toClientId,
            source: 'invite'
        });

        inviter.roomId = room.id;
        invitee.roomId = room.id;
        room.playerNames.X = inviter.username;
        room.playerNames.O = invitee.username;
        room.status = 'active';

        await this.save();
        return this.json({ ok: true, roomId: room.id });
    }

    async createRoomFromCode(request, state) {
        const body = await this.parseJson(request);
        const clientId = body?.clientId;
        const boardSize = normalizeBoardSize(body?.boardSize);
        const user = state.users[clientId];

        if (!clientId || !user) {
            return this.error('You need to register first.', 404);
        }

        if (user.roomId) {
            return this.error('You are already in a match.', 409);
        }

        const room = this.createRoom({ boardSize, ownerClientId: clientId, source: 'code' });
        room.playerNames.X = user.username;
        user.roomId = room.id;
        await this.save();
        return this.json({ ok: true, roomId: room.id, code: room.code });
    }

    async joinRoomByCode(request, state) {
        const body = await this.parseJson(request);
        const clientId = body?.clientId;
        const code = String(body?.code || '').trim().toUpperCase();
        const user = state.users[clientId];

        if (!clientId || !user) {
            return this.error('You need to register first.', 404);
        }

        if (user.roomId) {
            return this.error('You are already in a match.', 409);
        }

        const roomId = state.codes[code];
        if (!roomId) {
            return this.error('That code does not exist.', 404);
        }

        const room = state.rooms[roomId];
        if (!room) {
            return this.error('That room is no longer available.', 404);
        }

        if (room.players.X === clientId) {
            return this.error('You created this room. Share the code instead.', 409);
        }

        if (room.players.O) {
            return this.error('That room is already full.', 409);
        }

        room.players.O = clientId;
        room.playerNames.O = user.username;
        room.status = 'active';
        room.currentTurnClientId = room.players.X;
        user.roomId = room.id;
        delete state.codes[code];

        await this.save();
        return this.json({ ok: true, roomId: room.id });
    }

    async getRoomState(url, state) {
        const roomId = url.searchParams.get('roomId');
        const clientId = url.searchParams.get('clientId');
        const room = this.getRoom(roomId);

        if (!room) {
            return this.error('Room not found.', 404);
        }

        if (this.getPlayerRole(room, clientId) === null) {
            return this.error('You are not part of this room.', 403);
        }

        return this.json(this.buildStatePayload(room, clientId));
    }

    async applyMove(request, state) {
        const body = await this.parseJson(request);
        const roomId = body?.roomId;
        const clientId = body?.clientId;
        const index = Number(body?.index);
        this.touchUser(clientId);
        const room = this.getRoom(roomId);

        if (!room) {
            return this.error('Room not found.', 404);
        }

        const role = this.getPlayerRole(room, clientId);
        if (!role) {
            return this.error('You are not part of this room.', 403);
        }

        if (room.status === 'finished') {
            return this.error('The match already ended.', 409);
        }

        if (room.status !== 'active') {
            return this.error('The match is not active yet.', 409);
        }

        if (room.currentTurnClientId !== clientId) {
            return this.error('It is not your turn.', 409);
        }

        if (!Number.isInteger(index) || index < 0 || index >= room.board.length || room.board[index]) {
            return this.error('That move is not valid.', 422);
        }

        room.board[index] = role;
        room.currentPlayer = room.currentPlayer === 'X' ? 'O' : 'X';
        room.currentTurnClientId = room.players[room.currentPlayer];
        room.updatedAt = Date.now();

        if (this.checkWinner(room.board, room.boardSize, room.winningLength, role)) {
            room.status = 'finished';
            room.winner = role;
        } else if (room.board.every((cell) => cell !== '')) {
            room.status = 'finished';
            room.winner = 'draw';
        }

        await this.save();
        return this.json(this.buildStatePayload(room, clientId));
    }

    async resetRoom(request, state) {
        const body = await this.parseJson(request);
        const roomId = body?.roomId;
        const clientId = body?.clientId;
        this.touchUser(clientId);
        const room = this.getRoom(roomId);

        if (!room) {
            return this.error('Room not found.', 404);
        }

        if (!this.getPlayerRole(room, clientId)) {
            return this.error('You are not part of this room.', 403);
        }

        room.board = Array(room.boardSize * room.boardSize).fill('');
        room.currentPlayer = 'X';
        room.currentTurnClientId = room.players.X;
        room.status = room.players.O ? 'active' : 'waiting';
        room.winner = null;
        room.leftBy = null;
        room.leftByName = null;
        room.updatedAt = Date.now();

        await this.save();
        return this.json(this.buildStatePayload(room, clientId));
    }

    async leaveRoom(request, state) {
        const body = await this.parseJson(request);
        const roomId = body?.roomId;
        const clientId = body?.clientId;
        const room = this.getRoom(roomId);
        const user = state.users[clientId];

        if (!room) {
            if (user) {
                user.roomId = null;
            }
            await this.save();
            return this.error('Room not found.', 404);
        }

        const role = this.getPlayerRole(room, clientId);
        if (!role) {
            return this.error('You are not part of this room.', 403);
        }

        if (user) {
            user.roomId = null;
        }

        const remainingId = role === 'X' ? room.players.O : room.players.X;

        if (!remainingId) {
            this.cleanupRoomReferences(room);
        } else {
            room.leftByName = room.playerNames[role] || 'Opponent';
            room.players[role] = null;
            room.status = 'finished';
            room.leftBy = clientId;
            room.updatedAt = Date.now();
            if (room.code) {
                delete this.cache.codes[room.code];
            }
        }

        await this.save();
        return this.json({ ok: true });
    }
}