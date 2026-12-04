const apiFetch = OnlineShared.apiFetch;
const getInviteLink = OnlineShared.getInviteLink;
const setInviteLinkStatus = OnlineShared.setInviteLinkStatus;

const urlParams = new URLSearchParams(window.location.search);
const roomIdParam = urlParams.get('roomId');
const clientIdParam = urlParams.get('clientId') || localStorage.getItem('ttt-online-client-id');
if (urlParams.has('clientId')) {
    urlParams.delete('clientId');
    const remainingQuery = urlParams.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${remainingQuery ? `?${remainingQuery}` : ''}`);
}

const boardElement = document.getElementById('board');
const statusElement = document.getElementById('status');
const resetBtn = document.getElementById('resetBtn');
const backBtn = document.getElementById('backBtn');
const roomMeta = document.getElementById('room-meta');
const copyInviteLinkBtn = document.getElementById('copy-invite-link-btn');

if (!statusElement.hasAttribute('aria-live')) {
    statusElement.setAttribute('aria-live', 'polite');
}

let currentRoom = null;
let refreshTimer = null;
let moveInFlight = false;
let boardSignature = '';
let stopped = false;

function stopPolling() {
    stopped = true;
    if (refreshTimer) {
        clearInterval(refreshTimer);
        refreshTimer = null;
    }
}

function goToLobby() {
    stopPolling();
    window.location.href = 'online-multiplayer.html';
}

function boardSignatureFor(room) {
    return `${room.boardSize}|${room.board.join(',')}|${room.status}|${room.currentTurnClientId}|${room.leftBy || ''}`;
}

function cellAriaLabel(index, room) {
    const row = Math.floor(index / room.boardSize) + 1;
    const column = (index % room.boardSize) + 1;
    const value = room.board[index];
    const state = value ? `${value} mark` : 'empty';
    return `Row ${row}, Column ${column}, ${state}`;
}

function renderBoard(room) {
    boardElement.dataset.size = String(room.boardSize);
    const signature = boardSignatureFor(room);
    if (signature === boardSignature) {
        return;
    }
    boardSignature = signature;

    if (boardElement.children.length !== room.board.length) {
        boardElement.innerHTML = '';
        room.board.forEach((value, index) => {
            const cell = document.createElement('div');
            cell.className = 'cell';
            cell.dataset.index = String(index);
            cell.setAttribute('role', 'button');
            cell.setAttribute('tabindex', '0');
            boardElement.appendChild(cell);
        });
    }

    const myTurn = room.status === 'active' && !room.leftBy && room.currentTurnClientId === clientIdParam;
    room.board.forEach((value, index) => {
        const cell = boardElement.children[index];

        const mark = value || '';
        if (cell.textContent !== mark) {
            cell.textContent = mark;
        }

        cell.classList.toggle('taken', Boolean(value));
        cell.classList.toggle('x', value === 'X');
        cell.classList.toggle('o', value === 'O');
        cell.classList.toggle('clickable', myTurn && !value);

        const ariaLabel = cellAriaLabel(index, room);
        if (cell.getAttribute('aria-label') !== ariaLabel) {
            cell.setAttribute('aria-label', ariaLabel);
        }
        cell.setAttribute('aria-disabled', myTurn && !value ? 'false' : 'true');
    });
}

function updateStatus(room) {
    if (room.leftBy) {
        statusElement.textContent = `${room.leftByName || 'Opponent'} left the game.`;
        return;
    }

    const role = room.players.X === clientIdParam ? 'X' : room.players.O === clientIdParam ? 'O' : '?';
    if (room.status === 'waiting') {
        statusElement.textContent = room.code ? `Waiting for an opponent. Share code ${room.code}.` : 'Waiting for an opponent to accept the invite.';
        return;
    }

    if (room.status === 'finished') {
        if (room.winner === 'draw') {
            statusElement.textContent = 'It is a draw.';
        } else if (room.winner) {
            statusElement.textContent = `Player ${room.winner} wins!`;
        } else {
            statusElement.textContent = 'Match finished.';
        }
        return;
    }

    if (room.currentTurnClientId === clientIdParam) {
        statusElement.textContent = `You are ${role}. Your turn.`;
    } else {
        const turnRole = room.currentPlayer;
        statusElement.textContent = `You are ${role}. Waiting for Player ${turnRole}.`;
    }
}

function updateRoomMeta(room) {
    const playerNames = [`X: ${room.playerNames.X || 'Waiting'}`, `O: ${room.playerNames.O || 'Waiting'}`];
    roomMeta.textContent = `Code ${room.code || 'private'} · ${room.boardSize}x${room.boardSize} · ${playerNames.join(' · ')}`;

    if (copyInviteLinkBtn) {
        copyInviteLinkBtn.hidden = !room.code || Boolean(room.leftBy);
    }
}

async function refreshRoom() {
    if (!roomIdParam || !clientIdParam) {
        goToLobby();
        return;
    }

    try {
        const room = await apiFetch(`/room?roomId=${encodeURIComponent(roomIdParam)}&clientId=${encodeURIComponent(clientIdParam)}`);
        currentRoom = room;
        updateRoomMeta(room);
        renderBoard(room);
        updateStatus(room);

        if (room.leftBy) {
            stopPolling();
        }
    } catch (error) {
        if (error.status === 404) {
            statusElement.textContent = 'This match no longer exists.';
            stopPolling();
            window.setTimeout(() => {
                window.location.href = 'online-multiplayer.html';
            }, 2000);
            return;
        }
        if (error.status === 403) {
            statusElement.textContent = 'You are not part of this room.';
            stopPolling();
            return;
        }
        statusElement.textContent = error?.message || 'Unknown error';
    }
}

async function copyInviteLink() {
    if (!currentRoom?.code) {
        setInviteLinkStatus('This room does not have a shareable code.', true);
        return;
    }

    const link = getInviteLink(currentRoom.code);
    try {
        await navigator.clipboard.writeText(link);
        setInviteLinkStatus('Invite link copied to clipboard.');
    } catch {
        setInviteLinkStatus(link);
    }
}

function cellIndexFromEvent(event) {
    const cell = event.target.closest('.cell');
    if (!cell || !boardElement.contains(cell)) {
        return null;
    }
    return Number(cell.dataset.index);
}

async function submitMove(index) {
    if (moveInFlight || stopped) {
        return;
    }
    if (!currentRoom || currentRoom.status !== 'active' || currentRoom.leftBy) {
        return;
    }
    if (!Number.isInteger(index) || index < 0 || index >= currentRoom.board.length || currentRoom.board[index]) {
        return;
    }
    if (currentRoom.currentTurnClientId !== clientIdParam) {
        statusElement.textContent = 'It is not your turn yet.';
        return;
    }

    moveInFlight = true;
    try {
        await apiFetch('/room/move', {
            method: 'POST',
            body: JSON.stringify({
                roomId: roomIdParam,
                clientId: clientIdParam,
                index
            })
        });
        await refreshRoom();
    } catch (error) {
        statusElement.textContent = error?.message || 'Unknown error';
        await refreshRoom().catch(() => {});
    } finally {
        moveInFlight = false;
    }
}

function makeMove(event) {
    const index = cellIndexFromEvent(event);
    if (index !== null) {
        submitMove(index);
    }
}

function makeMoveFromKey(event) {
    if (event.key !== 'Enter' && event.key !== ' ') {
        return;
    }
    const index = cellIndexFromEvent(event);
    if (index !== null) {
        event.preventDefault();
        submitMove(index);
    }
}

async function resetGame() {
    try {
        await apiFetch('/room/reset', {
            method: 'POST',
            body: JSON.stringify({
                roomId: roomIdParam,
                clientId: clientIdParam
            })
        });
        await refreshRoom();
    } catch (error) {
        statusElement.textContent = error?.message || 'Unknown error';
    }
}

async function leaveMatch() {
    stopPolling();
    try {
        await apiFetch('/room/leave', {
            method: 'POST',
            body: JSON.stringify({
                roomId: roomIdParam,
                clientId: clientIdParam
            })
        });
    } catch {
        // Best-effort leave.
    }

    window.location.href = 'online-multiplayer.html';
}

boardElement.addEventListener('click', makeMove);
boardElement.addEventListener('keydown', makeMoveFromKey);
resetBtn.addEventListener('click', resetGame);
backBtn.addEventListener('click', leaveMatch);
copyInviteLinkBtn?.addEventListener('click', copyInviteLink);
window.addEventListener('pagehide', stopPolling);

refreshRoom();
refreshTimer = window.setInterval(refreshRoom, 1500);