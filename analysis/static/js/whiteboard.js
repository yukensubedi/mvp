(function () {
    "use strict";

    const canvas = document.getElementById("whiteboardCanvas");
    const connectionLayer = document.querySelector(".connection-layer");
    if (!canvas || !connectionLayer) {
        return;
    }

    const toastRegion = document.getElementById("toastRegion");

    function readJSON(id, fallback) {
        const el = document.getElementById(id);
        if (!el) {
            return fallback;
        }
        try {
            return JSON.parse(el.textContent);
        } catch (error) {
            console.warn("Failed to parse JSON for", id, error);
            return fallback;
        }
    }

    function getCsrfToken() {
        const name = "csrftoken";
        const cookies = document.cookie ? document.cookie.split(";") : [];
        for (let i = 0; i < cookies.length; i += 1) {
            const cookie = cookies[i].trim();
            if (cookie.startsWith(name + "=")) {
                return decodeURIComponent(cookie.substring(name.length + 1));
            }
        }
        const input = document.querySelector('input[name="csrfmiddlewaretoken"]');
        if (input) {
            return input.value;
        }
        return "";
    }

    function cubicPath(x1, y1, x2, y2) {
        const deltaX = Math.max(Math.abs(x2 - x1) * 0.35, 60);
        const cp1x = x1 + deltaX;
        const cp2x = x2 - deltaX;
        return `M ${x1} ${y1} C ${cp1x} ${y1}, ${cp2x} ${y2}, ${x2} ${y2}`;
    }

    function formatRelative(isoString) {
        const date = new Date(isoString);
        if (Number.isNaN(date.getTime())) {
            return "Just now";
        }
        const diff = Date.now() - date.getTime();
        const minute = 60 * 1000;
        const hour = 60 * minute;
        const day = 24 * hour;
        if (diff < minute) {
            return "Just now";
        }
        if (diff < hour) {
            const minutes = Math.round(diff / minute);
            return `${minutes} min ago`;
        }
        if (diff < day) {
            const hours = Math.round(diff / hour);
            return `${hours} hr ago`;
        }
        return date.toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
        });
    }

    class Whiteboard {
        constructor(canvasEl, connectionLayerEl, toastEl) {
            this.canvas = canvasEl;
            this.connectionLayer = connectionLayerEl;
            this.toastRegion = toastEl;
            this.nodes = new Map();
            this.connections = [];
            this.pendingConnection = null;
            this.csrfToken = getCsrfToken();
            this.endpoints = {
                analyze: this.canvas.dataset.analyzeUrl,
                chat: this.canvas.dataset.chatUrl,
            };
            this.metricTargets = {
                total: document.querySelector('[data-role="metric-total"]'),
                confidence: document.querySelector('[data-role="metric-confidence"]'),
                platform: document.querySelector('[data-role="metric-platform"]'),
                platformCount: document.querySelector('[data-role="metric-platform-count"]'),
            };
            this.historyList = document.querySelector('[data-role="history-list"]');
            this.paletteItems = new Map();
            this.gridSize = 24;
        }

        init() {
            this.canvas.querySelectorAll(".board-node").forEach((el) => {
                this.registerNode(el);
            });
            window.requestAnimationFrame(() => this.updateConnections());
            window.addEventListener("resize", () => this.updateConnections());
            window.addEventListener("pointermove", (event) => this._handlePointerMove(event));
            window.addEventListener("pointerup", () => this.cancelPendingConnection());

            const palette = document.getElementById("blockPalette");
            if (palette) {
                palette.querySelectorAll(".palette-item").forEach((item) => {
                    const nodeId = item.dataset.nodeId || item.dataset.block;
                    if (nodeId) {
                        this.paletteItems.set(nodeId, item);
                        this.updatePaletteState(nodeId);
                    }
                });
                palette.addEventListener("click", (event) => {
                    const item = event.target.closest(".palette-item");
                    if (!item) {
                        return;
                    }
                    const nodeId = item.dataset.nodeId || item.dataset.block;
                    if (!nodeId) {
                        return;
                    }
                    this.focusNode(nodeId);
                });
            }
        }

        registerNode(el) {
            const type = el.dataset.nodeType || "generic";
            let node;
            if (type === "video") {
                node = new VideoNode(this, el);
            } else if (type === "insights") {
                node = new InsightsNode(this, el);
            } else if (type === "chat") {
                node = new ChatNode(this, el);
            } else {
                node = new BoardNode(this, el);
            }
            this.nodes.set(node.id, node);
            this.updatePaletteState(node.id);
            this.updateConnections();
            return node;
        }

        beginConnection(node, event) {
            const port = node.outputPort;
            if (!port || node.isRemoved) {
                return;
            }
            event.preventDefault();
            const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
            path.classList.add("connection-path", "is-pending");
            this.connectionLayer.appendChild(path);
            this.pendingConnection = {
                from: node,
                path,
            };
            node.armOutput(true);
            this._updatePendingPath(event.clientX, event.clientY);
        }

        _handlePointerMove(event) {
            if (!this.pendingConnection) {
                return;
            }
            this._updatePendingPath(event.clientX, event.clientY);
        }

        _updatePendingPath(clientX, clientY) {
            if (!this.pendingConnection) {
                return;
            }
            const start = this.pendingConnection.from.getPortPosition("output");
            if (!start) {
                return;
            }
            const canvasRect = this.canvas.getBoundingClientRect();
            const targetX = clientX - canvasRect.left;
            const targetY = clientY - canvasRect.top;
            this.pendingConnection.path.setAttribute("d", cubicPath(start.x, start.y, targetX, targetY));
        }

        completeConnection(targetNode) {
            if (!this.pendingConnection) {
                return;
            }
            const { from, path } = this.pendingConnection;
            if (from.id === targetNode.id) {
                this.cancelPendingConnection();
                return;
            }
            if (targetNode.isRemoved || !targetNode.inputPort) {
                from.armOutput(false);
                this.pendingConnection = null;
                path.remove();
                return;
            }
            const exists = this.connections.some(
                (connection) => connection.from === from.id && connection.to === targetNode.id,
            );
            from.armOutput(false);
            this.pendingConnection = null;
            if (exists) {
                path.remove();
                return;
            }
            path.classList.remove("is-pending");
            this.connections.push({ from: from.id, to: targetNode.id, path });
            this.updateConnections();
            this.showToast(`Connected ${from.getLabel()} → ${targetNode.getLabel()}`, "success");
        }

        cancelPendingConnection() {
            if (!this.pendingConnection) {
                return;
            }
            const { from, path } = this.pendingConnection;
            if (path) {
                path.remove();
            }
            if (from) {
                from.armOutput(false);
            }
            this.pendingConnection = null;
        }

        updateConnections() {
            this.connections = this.connections.filter((connection) => {
                const fromNode = this.nodes.get(connection.from);
                const toNode = this.nodes.get(connection.to);
                if (!fromNode || !toNode || fromNode.isRemoved || toNode.isRemoved) {
                    connection.path.remove();
                    return false;
                }
                const start = fromNode.getPortPosition("output");
                const end = toNode.getPortPosition("input");
                if (!start || !end) {
                    connection.path.remove();
                    return false;
                }
                connection.path.setAttribute("d", cubicPath(start.x, start.y, end.x, end.y));
                return true;
            });
        }

        send(fromId, eventName, payload) {
            this.connections.forEach((connection) => {
                if (connection.from === fromId) {
                    const node = this.nodes.get(connection.to);
                    if (node && !node.isRemoved && typeof node.receive === "function") {
                        node.receive(eventName, payload);
                    }
                }
            });
        }

        removeNode(target) {
            const node = typeof target === "string" ? this.nodes.get(target) : target;
            if (!node || node.isRemoved || node.removable === false) {
                return;
            }
            this.connections = this.connections.filter((connection) => {
                if (connection.from === node.id || connection.to === node.id) {
                    connection.path.remove();
                    return false;
                }
                return true;
            });
            if (this.pendingConnection && this.pendingConnection.from.id === node.id) {
                this.cancelPendingConnection();
            }
            node.isRemoved = true;
            node.element.setAttribute("hidden", "hidden");
            node.element.setAttribute("aria-hidden", "true");
            node.element.style.display = "none";
            node.armOutput(false);
            this.updatePaletteState(node.id, true);
            this.updateConnections();
            this.showToast(`${node.getLabel()} removed from the board.`, "info");
        }

        restoreNode(target) {
            const node = typeof target === "string" ? this.nodes.get(target) : target;
            if (!node || !node.isRemoved) {
                return;
            }
            node.isRemoved = false;
            node.element.removeAttribute("hidden");
            node.element.removeAttribute("aria-hidden");
            node.element.style.display = "";
            this.updateConnections();
            this.updatePaletteState(node.id, false);
            node.highlight();
            this.showToast(`${node.getLabel()} restored.`, "success");
        }

        updatePaletteState(nodeId, isRemoved) {
            const item = this.paletteItems.get(nodeId);
            if (!item) {
                return;
            }
            const node = this.nodes.get(nodeId);
            const removed = typeof isRemoved === "boolean" ? isRemoved : node?.isRemoved;
            item.classList.toggle("is-removed", Boolean(removed));
        }

        getCanvasDimensions() {
            return {
                width: this.canvas.clientWidth || this.canvas.offsetWidth || 0,
                height: this.canvas.clientHeight || this.canvas.offsetHeight || 0,
            };
        }

        snapValue(value) {
            if (!this.gridSize) {
                return value;
            }
            return Math.round(value / this.gridSize) * this.gridSize;
        }

        setMetrics(metrics) {
            if (!metrics) {
                return;
            }
            if (this.metricTargets.total) {
                this.metricTargets.total.textContent = metrics.total_runs ?? "0";
            }
            if (this.metricTargets.confidence) {
                const confidence = metrics.avg_confidence ?? 0;
                this.metricTargets.confidence.textContent = Number(confidence).toFixed(2);
            }
            if (this.metricTargets.platform) {
                const platformLabel = metrics.top_platform?.label ?? "—";
                this.metricTargets.platform.textContent = platformLabel;
            }
            if (this.metricTargets.platformCount) {
                const count = metrics.top_platform?.count ?? 0;
                this.metricTargets.platformCount.textContent = `${count} recent runs`;
            }
        }

        setHistory(entries) {
            if (!this.historyList) {
                return;
            }
            this.historyList.innerHTML = "";
            if (!entries || !entries.length) {
                const hint = document.createElement("p");
                hint.className = "empty-hint mb-0";
                hint.textContent = "No runs yet. Launch your first analysis to populate the history.";
                this.historyList.appendChild(hint);
                return;
            }
            entries.forEach((entry) => this.appendHistory(entry, false));
        }

        appendHistory(entry, prepend = true) {
            if (!this.historyList || !entry) {
                return;
            }
            const placeholder = this.historyList.querySelector(".empty-hint");
            if (placeholder) {
                placeholder.remove();
            }
            const item = document.createElement("div");
            item.className = "history-item";
            const confidence = typeof entry.confidence === "number" ? entry.confidence.toFixed(2) : entry.confidence;
            item.innerHTML = `
                <strong>${entry.platform ?? ""}</strong>
                <span class="d-block text-muted small">${formatRelative(entry.created_at ?? new Date().toISOString())}</span>
                <span class="d-block text-truncate small">${entry.url ?? ""}</span>
                <span class="d-block small">Confidence: ${confidence ?? "—"}</span>
            `;
            if (prepend) {
                this.historyList.prepend(item);
            } else {
                this.historyList.append(item);
            }
        }

        showToast(message, level = "info") {
            if (!this.toastRegion || !message) {
                return;
            }
            const toast = document.createElement("div");
            toast.className = "toast-message";
            if (level === "error") {
                toast.classList.add("is-error");
            } else if (level === "success") {
                toast.classList.add("is-success");
            }
            toast.textContent = message;
            this.toastRegion.appendChild(toast);
            window.setTimeout(() => {
                toast.classList.add("fade-out");
                toast.addEventListener(
                    "transitionend",
                    () => {
                        toast.remove();
                    },
                    { once: true },
                );
                toast.style.opacity = "0";
            }, 3200);
        }

        focusNode(nodeId) {
            const node = this.nodes.get(nodeId);
            if (!node) {
                return;
            }
            if (node.isRemoved) {
                this.restoreNode(node);
                return;
            }
            node.highlight();
        }

        handleAnalysisComplete(sourceId, payload) {
            if (!payload) {
                return;
            }
            this.setMetrics(payload.metrics);
            if (payload.log) {
                this.appendHistory({
                    platform: payload.log.platform_display,
                    url: payload.log.url,
                    confidence: payload.log.confidence,
                    created_at: payload.log.created_at,
                });
            }
            this.send(sourceId, "analysis:complete", payload);
        }

        seedInitialAnalysis(result) {
            if (!result) {
                return;
            }
            const payload = {
                platform: result.platform,
                url: result.url,
                objectives: result.objectives,
                result,
            };
            const insights = this.nodes.get("gemini-insights");
            if (insights && typeof insights.receive === "function") {
                insights.receive("analysis:insights", payload);
            }
            const chat = this.nodes.get("conversation-hub");
            if (chat && typeof chat.receive === "function") {
                chat.receive("analysis:insights", payload);
            }
        }
    }

    class BoardNode {
        constructor(board, element) {
            this.board = board;
            this.element = element;
            this.id = element.dataset.nodeId;
            this.type = element.dataset.nodeType;
            this.outputPort = element.querySelector('[data-port="output"]');
            this.inputPort = element.querySelector('[data-port="input"]');
            this.dragHandle =
                element.querySelector(".node-drag-handle") ||
                element.querySelector(".node-header") ||
                null;
            this.label = element.querySelector(".node-title")?.textContent?.trim() || this.id;
            this.removable = element.dataset.removable === "true";
            this.isRemoved = false;
            this.removeButton = element.querySelector('[data-role="remove-node"]');
            this._initDragging();
            this._initPorts();
            this._initRemoval();
        }

        getLabel() {
            return this.label || this.id;
        }

        _initDragging() {
            if (!this.dragHandle) {
                return;
            }
            this.dragHandle.addEventListener("pointerdown", (event) => {
                if (event.button && event.button !== 0) {
                    return;
                }
                if (this.isRemoved) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                this.element.classList.add("is-dragging");
                this.dragHandle.setPointerCapture(event.pointerId);
                const start = this.getPosition();
                this._dragState = {
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                    baseX: start.x,
                    baseY: start.y,
                };
            });
            this.dragHandle.addEventListener("pointermove", (event) => {
                if (!this._dragState || event.pointerId !== this._dragState.pointerId) {
                    return;
                }
                if (this.isRemoved) {
                    return;
                }
                event.preventDefault();
                const dx = event.clientX - this._dragState.startX;
                const dy = event.clientY - this._dragState.startY;
                this.setPosition(this._dragState.baseX + dx, this._dragState.baseY + dy);
                this.board.updateConnections();
            });
            this.dragHandle.addEventListener("pointerup", (event) => {
                if (!this._dragState || event.pointerId !== this._dragState.pointerId) {
                    return;
                }
                this.dragHandle.releasePointerCapture(event.pointerId);
                this.element.classList.remove("is-dragging");
                this._dragState = null;
                this.board.updateConnections();
            });
        }

        _initPorts() {
            if (this.outputPort) {
                this.outputPort.addEventListener("pointerdown", (event) => {
                    this.board.beginConnection(this, event);
                });
            }
            if (this.inputPort) {
                this.inputPort.addEventListener("pointerup", (event) => {
                    event.preventDefault();
                    this.board.completeConnection(this);
                });
            }
        }

        _initRemoval() {
            if (!this.removeButton) {
                return;
            }
            this.removeButton.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (!this.removable) {
                    this.board.showToast(`${this.getLabel()} cannot be removed.`, "error");
                    return;
                }
                this.board.removeNode(this);
            });
        }

        getPosition() {
            const style = this.element.style;
            const x = parseFloat(style.getPropertyValue("--node-x") || "0");
            const y = parseFloat(style.getPropertyValue("--node-y") || "0");
            return { x, y };
        }

        setPosition(x, y) {
            const dimensions = this.board.getCanvasDimensions();
            const width = this.element.offsetWidth || 0;
            const height = this.element.offsetHeight || 0;
            const maxX = Math.max(0, dimensions.width - width);
            const maxY = Math.max(0, dimensions.height - height);
            const clampedX = Math.min(Math.max(x, 0), maxX);
            const clampedY = Math.min(Math.max(y, 0), maxY);
            const snappedX = this.board.snapValue(clampedX);
            const snappedY = this.board.snapValue(clampedY);
            this.element.style.setProperty("--node-x", `${snappedX}px`);
            this.element.style.setProperty("--node-y", `${snappedY}px`);
        }

        getPortPosition(portType) {
            const port = portType === "output" ? this.outputPort : this.inputPort;
            if (!port) {
                return null;
            }
            const portRect = port.getBoundingClientRect();
            const canvasRect = this.board.canvas.getBoundingClientRect();
            return {
                x: portRect.left - canvasRect.left + portRect.width / 2,
                y: portRect.top - canvasRect.top + portRect.height / 2,
            };
        }

        armOutput(state) {
            if (this.outputPort) {
                this.outputPort.classList.toggle("is-active", Boolean(state));
            }
        }

        highlight() {
            if (this.isRemoved) {
                return;
            }
            this.element.classList.add("is-highlighted");
            if (typeof this.element.scrollIntoView === "function") {
                this.element.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
            }
            window.setTimeout(() => {
                this.element.classList.remove("is-highlighted");
            }, 1200);
        }

        // eslint-disable-next-line class-methods-use-this, no-unused-vars
        receive(_eventName, _payload) {}
    }

    class VideoNode extends BoardNode {
        constructor(board, element) {
            super(board, element);
            this.form = element.querySelector("form");
            this.statusEl = element.querySelector('[data-role="status"]');
            this.lastPayload = null;
            if (this.form) {
                this.form.addEventListener("submit", (event) => this._handleSubmit(event));
            }
        }

        setStatus(text) {
            if (this.statusEl) {
                this.statusEl.textContent = text;
            }
        }

        async _handleSubmit(event) {
            event.preventDefault();
            if (!this.form) {
                return;
            }
            const formData = new FormData(this.form);
            this.setStatus("Analyzing…");
            this.board.showToast("Sending video to Gemini…", "info");
            try {
                const response = await fetch(this.board.endpoints.analyze, {
                    method: "POST",
                    headers: {
                        "X-CSRFToken": this.board.csrfToken,
                    },
                    body: formData,
                });
                const payload = await response.json().catch(() => ({}));
                if (!response.ok || !payload.ok) {
                    const message = payload.error || this._firstErrorMessage(payload.errors) || "Analysis failed.";
                    this.setStatus("Error");
                    this.board.showToast(message, "error");
                    return;
                }
                this.lastPayload = payload.payload;
                this.setStatus("Complete");
                this.board.showToast("Analysis ready", "success");
                this.board.handleAnalysisComplete(this.id, payload.payload);
            } catch (error) {
                console.error("Analysis request failed", error);
                this.setStatus("Error");
                this.board.showToast("Network error while running analysis.", "error");
            }
        }

        _firstErrorMessage(errors) {
            if (!errors) {
                return null;
            }
            const fields = Object.keys(errors);
            if (!fields.length) {
                return null;
            }
            const first = errors[fields[0]];
            if (Array.isArray(first) && first.length) {
                return first[0];
            }
            return typeof first === "string" ? first : null;
        }

        receive(eventName, payload) {
            if (eventName === "analysis:complete") {
                this.lastPayload = payload;
                this.setStatus("Complete");
            }
        }
    }

    class InsightsNode extends BoardNode {
        constructor(board, element) {
            super(board, element);
            this.placeholder = element.querySelector('[data-role="insight-placeholder"]');
            this.container = element.querySelector('[data-role="insight-content"]');
            this.highlightsEl = element.querySelector('[data-role="highlights"]');
            this.recommendationsEl = element.querySelector('[data-role="recommendations"]');
            this.confidenceEl = element.querySelector('[data-role="confidence"]');
            this.rawEl = element.querySelector('[data-role="raw-response"]');
        }

        receive(eventName, payload) {
            if (eventName === "analysis:complete" || eventName === "analysis:insights") {
                this.render(payload?.result);
                this.board.send(this.id, "analysis:insights", payload);
            }
        }

        render(result) {
            if (!result) {
                return;
            }
            if (this.placeholder && this.container) {
                this.placeholder.classList.add("d-none");
                this.container.classList.remove("d-none");
            }
            if (this.confidenceEl) {
                const confidence = typeof result.confidence === "number" ? result.confidence : null;
                this.confidenceEl.textContent = confidence !== null ? confidence.toFixed(2) : "—";
            }
            if (this.highlightsEl) {
                this.highlightsEl.innerHTML = "";
                (result.highlights || []).forEach((item) => {
                    const li = document.createElement("li");
                    li.textContent = item;
                    this.highlightsEl.appendChild(li);
                });
            }
            if (this.recommendationsEl) {
                this.recommendationsEl.innerHTML = "";
                (result.recommendations || []).forEach((item) => {
                    const li = document.createElement("li");
                    li.textContent = item;
                    this.recommendationsEl.appendChild(li);
                });
            }
            if (this.rawEl) {
                this.rawEl.textContent = result.raw_response || "";
            }
        }
    }

    class ChatNode extends BoardNode {
        constructor(board, element) {
            super(board, element);
            this.chatWindow = element.querySelector('[data-role="chat-window"]');
            this.chatForm = element.querySelector('[data-role="chat-form"]');
            this.chatInput = element.querySelector('[data-role="chat-input"]');
            this.history = [];
            this.context = null;
            if (this.chatForm) {
                this.chatForm.addEventListener("submit", (event) => this._handleChat(event));
            }
        }

        receive(eventName, payload) {
            if (eventName === "analysis:insights" || eventName === "analysis:complete") {
                this.context = {
                    platform: payload?.platform,
                    url: payload?.url,
                    objectives: payload?.objectives,
                };
                this.history = [];
                this.enableChat(true);
                if (this.chatWindow) {
                    this.chatWindow.innerHTML = "";
                }
                const result = payload?.result;
                if (result && result.raw_response) {
                    this.addMessage("assistant", result.raw_response);
                } else {
                    this.addMessage(
                        "assistant",
                        "Insights are ready. Ask a question to explore experiments or messaging tweaks.",
                    );
                }
            }
        }

        enableChat(state) {
            if (this.chatInput) {
                this.chatInput.disabled = !state;
            }
            if (this.chatForm) {
                const submit = this.chatForm.querySelector("button[type='submit']");
                if (submit) {
                    submit.disabled = !state;
                }
            }
        }

        addMessage(role, content) {
            if (!this.chatWindow || !content) {
                return;
            }
            const isUser = role === "user";
            const messageEl = document.createElement("div");
            messageEl.className = "chat-message";
            const author = document.createElement("span");
            author.className = "chat-author";
            author.textContent = isUser ? "You" : "Assistant";
            const bubble = document.createElement("div");
            bubble.className = "chat-bubble";
            if (isUser) {
                bubble.classList.add("is-user");
            }
            bubble.textContent = content;
            messageEl.appendChild(author);
            messageEl.appendChild(bubble);
            this.chatWindow.appendChild(messageEl);
            this.chatWindow.scrollTop = this.chatWindow.scrollHeight;
            this.history.push({ role: isUser ? "user" : "assistant", content });
        }

        async _handleChat(event) {
            event.preventDefault();
            if (!this.chatInput || !this.context) {
                return;
            }
            const message = this.chatInput.value.trim();
            if (!message) {
                return;
            }
            this.chatInput.value = "";
            this.addMessage("user", message);
            try {
                const response = await fetch(this.board.endpoints.chat, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-CSRFToken": this.board.csrfToken,
                    },
                    body: JSON.stringify({
                        platform: this.context.platform,
                        url: this.context.url,
                        objectives: this.context.objectives,
                        history: this.history,
                        message,
                    }),
                });
                const payload = await response.json().catch(() => ({}));
                if (!response.ok || !payload.ok) {
                    const errorMessage = payload.error || "Gemini could not answer right now.";
                    this.board.showToast(errorMessage, "error");
                    return;
                }
                this.addMessage("assistant", payload.response);
            } catch (error) {
                console.error("Chat request failed", error);
                this.board.showToast("Network error while chatting with Gemini.", "error");
            }
        }
    }

    const board = new Whiteboard(canvas, connectionLayer, toastRegion);
    board.init();

    const metricsData = readJSON("metrics-data", null);
    const historyData = readJSON("history-data", []);
    const initialAnalysis = readJSON("initial-analysis", null);

    if (metricsData) {
        board.setMetrics(metricsData);
    }
    board.setHistory(historyData);
    if (initialAnalysis) {
        board.seedInitialAnalysis(initialAnalysis);
    }
})();
