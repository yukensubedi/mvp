(() => {
    const canvas = document.getElementById("whiteboardCanvas");
    const connectionLayer = document.querySelector(".connection-layer");
    const toastRegion = document.getElementById("toastRegion");
    if (!canvas || !connectionLayer) {
        return;
    }

    const SVG_NS = "http://www.w3.org/2000/svg";

    function getCsrfToken() {
        const cookie = document.cookie
            .split(";")
            .map((part) => part.trim())
            .find((part) => part.startsWith("csrftoken="));
        if (!cookie) {
            const tokenInput = document.querySelector("input[name='csrfmiddlewaretoken']");
            return tokenInput?.value || "";
        }
        return decodeURIComponent(cookie.split("=")[1]);
    }

    function readJSON(scriptId, fallback) {
        const script = document.getElementById(scriptId);
        if (!script) {
            return fallback;
        }
        try {
            return JSON.parse(script.textContent || "null");
        } catch (error) {
            console.warn("Failed to parse JSON script", scriptId, error);
            return fallback;
        }
    }

    function cubicPath(startX, startY, endX, endY) {
        const deltaX = Math.abs(endX - startX);
        const handle = Math.max(deltaX * 0.45, 60);
        const c1x = startX + handle;
        const c1y = startY;
        const c2x = endX - handle;
        const c2y = endY;
        return `M ${startX} ${startY} C ${c1x} ${c1y} ${c2x} ${c2y} ${endX} ${endY}`;
    }

    class Whiteboard {
        constructor(canvasEl, layerEl, toastEl) {
            this.canvas = canvasEl;
            this.connectionLayer = layerEl;
            this.toastRegion = toastEl;
            this.stage = this.canvas.closest(".whiteboard-stage");
            this.nodes = new Map();
            this.connections = [];
            this.pendingConnection = null;
            this.hoverTarget = null;
            this.lastPayloads = new Map();
            this.paletteItems = new Map();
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

            this._onPointerMove = (event) => this._handlePointerMove(event);
            this._onPointerUp = () => this._completePendingConnection();
        }

        init() {
            this.canvas.querySelectorAll(".board-node").forEach((element) => {
                this.registerNode(element);
            });
            this._initPalette();
            this._initPanelToggles();
            window.addEventListener("resize", () => this.updateConnections());
            document.addEventListener("pointermove", this._onPointerMove);
            document.addEventListener("pointerup", this._onPointerUp);
            this.ensureDefaultConnections();
            this.updateConnections();
        }

        _initPalette() {
            const palette = document.getElementById("blockPalette");
            if (!palette) {
                return;
            }
            palette.querySelectorAll(".palette-item").forEach((item) => {
                const nodeId = item.dataset.nodeId || item.dataset.block;
                if (!nodeId) {
                    return;
                }
                this.paletteItems.set(nodeId, item);
                item.addEventListener("click", () => {
                    const node = this.nodes.get(nodeId);
                    if (!node) {
                        return;
                    }
                    if (node.isRemoved) {
                        this.restoreNode(node);
                    } else {
                        node.highlight();
                    }
                });
            });
            this._syncPaletteState();
        }

        _initPanelToggles() {
            if (!this.stage) {
                return;
            }
            const toggles = document.querySelectorAll("[data-panel-toggle]");
            toggles.forEach((button) => {
                const panel = button.dataset.panelToggle;
                if (!panel) {
                    return;
                }
                button.addEventListener("click", () => {
                    this.stage.classList.toggle(`panel-open--${panel}`);
                });
            });
        }

        registerNode(element) {
            const type = element.dataset.nodeType;
            let node;
            if (type === "video") {
                node = new VideoNode(this, element);
            } else if (type === "insights") {
                node = new InsightsNode(this, element);
            } else if (type === "chat") {
                node = new ChatNode(this, element);
            } else {
                node = new BoardNode(this, element);
            }
            this.nodes.set(node.id, node);
            return node;
        }

        ensureDefaultConnections() {
            const defaults = [
                ["video-source", "gemini-insights"],
                ["video-source", "conversation-hub"],
            ];
            defaults.forEach(([from, to]) => {
                if (!this._hasConnection(from, to)) {
                    this.createConnection(from, to);
                }
            });
        }

        _createPath(isPending) {
            const path = document.createElementNS(SVG_NS, "path");
            path.classList.add("connection-line");
            if (isPending) {
                path.classList.add("is-pending");
            }
            this.connectionLayer.appendChild(path);
            return path;
        }

        _hasConnection(fromId, toId) {
            return this.connections.some((connection) => connection.from === fromId && connection.to === toId);
        }

        createConnection(fromId, toId) {
            const fromNode = this.nodes.get(fromId);
            const toNode = this.nodes.get(toId);
            if (!fromNode || !toNode || fromNode.isRemoved || toNode.isRemoved) {
                return null;
            }
            if (this._hasConnection(fromId, toId)) {
                return null;
            }
            const path = this._createPath(false);
            const connectionId = `conn-${Date.now()}-${Math.random().toString(16).slice(2)}`;
            path.dataset.connectionId = connectionId;
            path.addEventListener("dblclick", () => this.removeConnection(connectionId, true));
            this.connections.push({ id: connectionId, from: fromId, to: toId, path });
            this.updateConnections();
            this._deliverCachedPayload(fromId, toNode);
            return connectionId;
        }

        beginConnection(node, event) {
            if (node.isRemoved || !node.outputPort) {
                return;
            }
            event.preventDefault();
            this.cancelPendingConnection();
            const path = this._createPath(true);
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
            const { from, path } = this.pendingConnection;
            const start = from.getPortPosition("output");
            if (!start || !path) {
                return;
            }
            let target;
            if (this.hoverTarget) {
                target = this.hoverTarget.getPortPosition("input");
            }
            if (!target && typeof clientX === "number" && typeof clientY === "number") {
                const canvasRect = this.canvas.getBoundingClientRect();
                target = {
                    x: clientX - canvasRect.left,
                    y: clientY - canvasRect.top,
                };
            }
            if (!target) {
                return;
            }
            path.setAttribute("d", cubicPath(start.x, start.y, target.x, target.y));
        }

        setHoverTarget(node) {
            if (this.hoverTarget === node) {
                return;
            }
            if (this.hoverTarget) {
                this.hoverTarget.setConnectionHover(false);
            }
            this.hoverTarget = node;
            if (node) {
                node.setConnectionHover(true);
            }
            this._updatePendingPath(null, null);
        }

        clearHoverTarget(node) {
            if (this.hoverTarget !== node) {
                return;
            }
            if (this.hoverTarget) {
                this.hoverTarget.setConnectionHover(false);
            }
            this.hoverTarget = null;
            this._updatePendingPath(null, null);
        }

        _completePendingConnection() {
            if (!this.pendingConnection) {
                return;
            }
            const { from, path } = this.pendingConnection;
            const target = this.hoverTarget;
            from.armOutput(false);
            if (!target || target === from || !target.inputPort || target.isRemoved) {
                path.remove();
                this.pendingConnection = null;
                return;
            }
            const connectionId = this.createConnection(from.id, target.id);
            path.remove();
            this.pendingConnection = null;
            if (connectionId) {
                this.showToast(`Connected ${from.getLabel()} → ${target.getLabel()}`, "success");
            }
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

        removeConnection(connectionId, notify = false) {
            const index = this.connections.findIndex((connection) => connection.id === connectionId);
            if (index === -1) {
                return;
            }
            const [connection] = this.connections.splice(index, 1);
            connection.path?.remove();
            this.updateConnections();
            if (notify) {
                this.showToast("Connection removed", "info");
            }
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
            this._syncPortState();
        }

        _syncPortState() {
            const usage = new Map();
            this.connections.forEach((connection) => {
                const outKey = `${connection.from}:output`;
                const inKey = `${connection.to}:input`;
                usage.set(outKey, (usage.get(outKey) || 0) + 1);
                usage.set(inKey, (usage.get(inKey) || 0) + 1);
            });
            this.nodes.forEach((node) => {
                node.setPortLinked("output", (usage.get(`${node.id}:output") || 0) > 0);
                node.setPortLinked("input", (usage.get(`${node.id}:input") || 0) > 0);
            });
        }

        broadcast(fromId, eventName, payload) {
            if (!fromId) {
                return;
            }
            this.lastPayloads.set(fromId, { eventName, payload });
            this.connections.forEach((connection) => {
                if (connection.from !== fromId) {
                    return;
                }
                const node = this.nodes.get(connection.to);
                if (node && typeof node.receive === "function") {
                    node.receive(eventName, payload);
                }
            });
        }

        _deliverCachedPayload(fromId, targetNode) {
            if (!targetNode) {
                return;
            }
            const cached = this.lastPayloads.get(fromId);
            if (!cached) {
                return;
            }
            if (typeof targetNode.receive === "function") {
                targetNode.receive(cached.eventName, cached.payload);
            }
        }

        removeNode(node) {
            const target = typeof node === "string" ? this.nodes.get(node) : node;
            if (!target || target.isRemoved || target.removable === false) {
                return;
            }
            target.isRemoved = true;
            target.element.setAttribute("hidden", "hidden");
            target.element.style.display = "none";
            this.connections = this.connections.filter((connection) => {
                if (connection.from === target.id || connection.to === target.id) {
                    connection.path.remove();
                    return false;
                }
                return true;
            });
            this.updateConnections();
            this._syncPaletteState();
            this.showToast(`${target.getLabel()} removed`, "info");
        }

        restoreNode(node) {
            const target = typeof node === "string" ? this.nodes.get(node) : node;
            if (!target || !target.isRemoved) {
                return;
            }
            target.isRemoved = false;
            target.element.removeAttribute("hidden");
            target.element.style.display = "";
            if (target.defaultPosition) {
                target.setPosition(target.defaultPosition.x, target.defaultPosition.y);
            }
            this.updateConnections();
            this._syncPaletteState();
            target.highlight();
            this._deliverCachedPayload("video-source", target);
            this.ensureDefaultConnections();
        }

        _syncPaletteState() {
            this.paletteItems.forEach((item, nodeId) => {
                const node = this.nodes.get(nodeId);
                if (!node) {
                    return;
                }
                item.classList.toggle("is-removed", node.isRemoved);
            });
        }

        setMetrics(data) {
            if (!data) {
                return;
            }
            if (this.metricTargets.total) {
                this.metricTargets.total.textContent = data.total_runs ?? data.total ?? "0";
            }
            if (this.metricTargets.confidence) {
                const value = data.avg_confidence ?? data.avgConfidence ?? data.confidence;
                this.metricTargets.confidence.textContent = typeof value === "number" ? value.toFixed(2) : value ?? "—";
            }
            if (this.metricTargets.platform) {
                const platform = data.top_platform?.label ?? data.topPlatform?.label ?? "—";
                this.metricTargets.platform.textContent = platform || "—";
            }
            if (this.metricTargets.platformCount) {
                const count = data.top_platform?.count ?? data.topPlatform?.count;
                if (typeof count === "number") {
                    this.metricTargets.platformCount.textContent = `${count} recent runs`;
                }
            }
        }

        setHistory(entries) {
            if (!this.historyList) {
                return;
            }
            this.historyList.innerHTML = "";
            entries.forEach((entry) => this.appendHistory(entry, { append: true }));
        }

        appendHistory(entry, { append = false } = {}) {
            if (!this.historyList || !entry) {
                return;
            }
            const item = document.createElement("div");
            item.className = "history-item";
            const confidence = typeof entry.confidence === "number" ? entry.confidence.toFixed(2) : entry.confidence;
            item.innerHTML = `
                <strong>${entry.platform_display || entry.platform || ""}</strong>
                <span class="d-block text-muted small">${entry.created_at ? new Date(entry.created_at).toLocaleString() : ""}</span>
                <span class="d-block text-truncate small">${entry.url || ""}</span>
                <span class="d-block small">Confidence: ${confidence ?? "—"}</span>
            `;
            if (append) {
                this.historyList.append(item);
            } else {
                this.historyList.prepend(item);
            }
        }

        showToast(message, level = "info") {
            if (!this.toastRegion || !message) {
                return;
            }
            const toast = document.createElement("div");
            toast.className = "toast-message";
            if (level === "success") {
                toast.classList.add("is-success");
            } else if (level === "error") {
                toast.classList.add("is-error");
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
            }, 3400);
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
                element.querySelector(".node-drag-handle") || element.querySelector(".node-header");
            this.label = element.querySelector(".node-title")?.textContent?.trim() || this.id;
            this.removable = element.dataset.removable === "true";
            this.isRemoved = false;
            this.removeButton = element.querySelector('[data-role="remove-node"]');
            this.resizeHandle = element.querySelector('[data-role="resize-handle"]');
            this.defaultPosition = {
                x: parseFloat(element.style.getPropertyValue("--node-x")) || 0,
                y: parseFloat(element.style.getPropertyValue("--node-y")) || 0,
            };
            this.resizeConfig = {
                minWidth: Number.parseFloat(element.dataset.minWidth) || 280,
                maxWidth: Number.parseFloat(element.dataset.maxWidth) || 720,
                minHeight: Number.parseFloat(element.dataset.minHeight) || 240,
                maxHeight: Number.parseFloat(element.dataset.maxHeight) || 720,
            };
            this._initDragging();
            this._initPorts();
            this._initRemoval();
            this._initResize();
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
                event.preventDefault();
                this.dragHandle.setPointerCapture(event.pointerId);
                const start = this.getPosition();
                this._dragState = {
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                    baseX: start.x,
                    baseY: start.y,
                };
                this.element.classList.add("is-dragging");
            });
            this.dragHandle.addEventListener("pointermove", (event) => {
                if (!this._dragState || event.pointerId !== this._dragState.pointerId) {
                    return;
                }
                event.preventDefault();
                const dx = event.clientX - this._dragState.startX;
                const dy = event.clientY - this._dragState.startY;
                this.setPosition(this._dragState.baseX + dx, this._dragState.baseY + dy);
                this.board.updateConnections();
            });
            const finishDrag = (event) => {
                if (!this._dragState || event.pointerId !== this._dragState.pointerId) {
                    return;
                }
                this.dragHandle.releasePointerCapture(event.pointerId);
                this._dragState = null;
                this.element.classList.remove("is-dragging");
                this.board.updateConnections();
            };
            this.dragHandle.addEventListener("pointerup", finishDrag);
            this.dragHandle.addEventListener("lostpointercapture", () => {
                this._dragState = null;
                this.element.classList.remove("is-dragging");
            });
        }

        _initPorts() {
            if (this.outputPort) {
                this.outputPort.addEventListener("pointerdown", (event) => {
                    this.board.beginConnection(this, event);
                });
            }
            if (this.inputPort) {
                this.inputPort.addEventListener("pointerenter", () => this.board.setHoverTarget(this));
                this.inputPort.addEventListener("pointerleave", () => this.board.clearHoverTarget(this));
            }
        }

        _initRemoval() {
            if (!this.removeButton) {
                return;
            }
            this.removeButton.addEventListener("click", (event) => {
                event.preventDefault();
                if (!this.removable) {
                    return;
                }
                this.board.removeNode(this);
            });
        }

        _initResize() {
            if (!this.resizeHandle) {
                return;
            }
            this.resizeHandle.addEventListener("pointerdown", (event) => {
                if (event.button && event.button !== 0) {
                    return;
                }
                event.preventDefault();
                this.resizeHandle.setPointerCapture(event.pointerId);
                const rect = this.element.getBoundingClientRect();
                this._resizeState = {
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                    baseWidth: rect.width,
                    baseHeight: rect.height,
                };
            });
            this.resizeHandle.addEventListener("pointermove", (event) => {
                if (!this._resizeState || event.pointerId !== this._resizeState.pointerId) {
                    return;
                }
                event.preventDefault();
                const dx = event.clientX - this._resizeState.startX;
                const dy = event.clientY - this._resizeState.startY;
                const nextWidth = this._resizeState.baseWidth + dx;
                const nextHeight = this._resizeState.baseHeight + dy;
                this.setSize(nextWidth, nextHeight);
                this.board.updateConnections();
            });
            const finishResize = (event) => {
                if (!this._resizeState || event.pointerId !== this._resizeState.pointerId) {
                    return;
                }
                this.resizeHandle.releasePointerCapture(event.pointerId);
                this._resizeState = null;
                this.board.updateConnections();
            };
            this.resizeHandle.addEventListener("pointerup", finishResize);
            this.resizeHandle.addEventListener("lostpointercapture", () => {
                this._resizeState = null;
            });
        }

        getPosition() {
            const x = parseFloat(this.element.style.getPropertyValue("--node-x") || "0");
            const y = parseFloat(this.element.style.getPropertyValue("--node-y") || "0");
            return { x, y };
        }

        setPosition(x, y) {
            const bounds = this.board.canvas.getBoundingClientRect();
            const width = this.element.offsetWidth || 0;
            const height = this.element.offsetHeight || 0;
            const maxX = Math.max(0, bounds.width - width);
            const maxY = Math.max(0, bounds.height - height);
            const clampedX = Math.min(Math.max(x, 0), maxX);
            const clampedY = Math.min(Math.max(y, 0), maxY);
            this.element.style.setProperty("--node-x", `${Math.round(clampedX)}px`);
            this.element.style.setProperty("--node-y", `${Math.round(clampedY)}px`);
        }

        setSize(width, height) {
            if (typeof width === "number" && Number.isFinite(width)) {
                const clampedWidth = Math.max(
                    this.resizeConfig.minWidth,
                    Math.min(width, this.resizeConfig.maxWidth),
                );
                this.element.style.setProperty("--node-width", `${Math.round(clampedWidth)}px`);
            }
            if (typeof height === "number" && Number.isFinite(height)) {
                const clampedHeight = Math.max(
                    this.resizeConfig.minHeight,
                    Math.min(height, this.resizeConfig.maxHeight),
                );
                this.element.style.setProperty("--node-height", `${Math.round(clampedHeight)}px`);
                this.element.classList.add("has-height");
            }
        }

        getPortPosition(port) {
            const target = port === "output" ? this.outputPort : this.inputPort;
            if (!target) {
                return null;
            }
            const portRect = target.getBoundingClientRect();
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
            this.element.classList.add("is-focused");
            window.setTimeout(() => {
                this.element.classList.remove("is-focused");
            }, 800);
        }

        setConnectionHover(state) {
            if (this.inputPort) {
                this.inputPort.classList.toggle("is-hovered", Boolean(state));
            }
            this.element.classList.toggle("is-hovered", Boolean(state));
        }

        setPortLinked(port, state) {
            const target = port === "output" ? this.outputPort : this.inputPort;
            if (target) {
                target.classList.toggle("is-linked", Boolean(state));
            }
        }

        receive() {}
    }

    class VideoNode extends BoardNode {
        constructor(board, element) {
            super(board, element);
            this.form = element.querySelector("form");
            this.statusLabel = element.querySelector('[data-role="status"]');
            if (this.form) {
                this.form.addEventListener("submit", (event) => this._handleSubmit(event));
            }
        }

        _setStatus(text) {
            if (this.statusLabel) {
                this.statusLabel.textContent = text;
            }
        }

        async _handleSubmit(event) {
            event.preventDefault();
            if (!this.form) {
                return;
            }
            const formData = new FormData(this.form);
            this._setStatus("Analyzing…");
            const submit = this.form.querySelector("button[type='submit']");
            if (submit) {
                submit.disabled = true;
            }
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
                    const errorMessage = payload.error || "Analysis failed.";
                    this.board.showToast(errorMessage, "error");
                    this._setStatus("Failed");
                    return;
                }
                const data = payload.payload;
                this.board.setMetrics(data.metrics);
                if (data.log) {
                    this.board.appendHistory(data.log);
                }
                this.board.broadcast(this.id, "analysis", data);
                this.board.showToast("Analysis complete", "success");
                this._setStatus("Complete");
            } catch (error) {
                console.error("Analysis request failed", error);
                this.board.showToast("Network error while running analysis.", "error");
                this._setStatus("Failed");
            } finally {
                if (submit) {
                    submit.disabled = false;
                }
            }
        }
    }

    class InsightsNode extends BoardNode {
        constructor(board, element) {
            super(board, element);
            this.placeholder = element.querySelector('[data-role="insight-placeholder"]');
            this.content = element.querySelector('[data-role="insight-content"]');
            this.highlightsList = element.querySelector('[data-role="highlights"]');
            this.recommendationsList = element.querySelector('[data-role="recommendations"]');
            this.confidence = element.querySelector('[data-role="confidence"]');
            this.summary = element.querySelector('[data-role="video-summary"]');
            this.raw = element.querySelector('[data-role="raw-response"]');
        }

        receive(eventName, payload) {
            if (eventName !== "analysis" || !payload) {
                return;
            }
            const result = payload.result || payload;
            if (this.placeholder) {
                this.placeholder.classList.add("d-none");
            }
            if (this.content) {
                this.content.classList.remove("d-none");
            }
            if (this.highlightsList) {
                this.highlightsList.innerHTML = "";
                (result.highlights || []).forEach((item) => {
                    const li = document.createElement("li");
                    li.textContent = item;
                    this.highlightsList.appendChild(li);
                });
            }
            if (this.recommendationsList) {
                this.recommendationsList.innerHTML = "";
                (result.recommendations || []).forEach((item) => {
                    const li = document.createElement("li");
                    li.textContent = item;
                    this.recommendationsList.appendChild(li);
                });
            }
            if (this.confidence) {
                const value = result.confidence;
                this.confidence.textContent = typeof value === "number" ? value.toFixed(2) : value ?? "—";
            }
            if (this.summary) {
                const metadata = result.metadata || payload.metadata;
                if (metadata && (metadata.title || metadata.author)) {
                    this.summary.classList.remove("d-none");
                    const author = metadata.author ? ` by ${metadata.author}` : "";
                    this.summary.textContent = `Analyzing “${metadata.title || ""}”${author}`;
                } else {
                    this.summary.classList.add("d-none");
                }
            }
            if (this.raw) {
                this.raw.textContent = result.raw_response || payload.raw_response || "";
            }
        }
    }

    class ChatNode extends BoardNode {
        constructor(board, element) {
            super(board, element);
            this.chatWindow = element.querySelector('[data-role="chat-window"]');
            this.chatForm = element.querySelector('[data-role="chat-form"]');
            this.chatInput = element.querySelector('[data-role="chat-input"]');
            this.placeholder = element.querySelector('[data-role="chat-placeholder"]');
            this.history = [];
            this.context = null;
            this.isSending = false;
            if (this.chatForm) {
                this.chatForm.addEventListener("submit", (event) => this._handleChat(event));
            }
        }

        receive(eventName, payload) {
            if (eventName !== "analysis" || !payload) {
                return;
            }
            this.context = {
                platform: payload.platform,
                url: payload.url,
                objectives: payload.objectives,
                metadata: payload.result?.metadata || payload.metadata,
                result: payload.result,
            };
            this.history = [];
            this._resetConversation();
            this.enableChat(true);
        }

        _resetConversation() {
            if (!this.chatWindow) {
                return;
            }
            this.chatWindow.innerHTML = "";
            const intro = this._buildIntroMessage(this.context?.result || this.context);
            if (intro) {
                this.addMessage("assistant", intro, { store: false });
            } else if (this.placeholder) {
                this.placeholder.classList.remove("d-none");
            }
        }

        enableChat(state) {
            if (this.chatInput) {
                this.chatInput.disabled = !state || this.isSending;
            }
            const submit = this.chatForm?.querySelector("button[type='submit']");
            if (submit) {
                submit.disabled = !state || this.isSending;
            }
        }

        _buildIntroMessage(result) {
            if (!result) {
                return "";
            }
            const segments = [];
            const metadata = result.metadata || this.context?.metadata;
            if (metadata?.title) {
                const creator = metadata.author ? ` by ${metadata.author}` : "";
                segments.push(`“${metadata.title}”${creator}`);
            }
            if (result.highlights && result.highlights.length) {
                segments.push(`Highlights: ${result.highlights.slice(0, 2).join(" · ")}`);
            }
            if (result.recommendations && result.recommendations.length) {
                segments.push(`Experiments: ${result.recommendations.slice(0, 2).join(" · ")}`);
            }
            return segments.join(" | ");
        }

        addMessage(role, content, { store = true } = {}) {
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
            if (store) {
                this.history.push({ role: isUser ? "user" : "assistant", content });
            }
        }

        showTyping() {
            if (!this.chatWindow || this.typingIndicator) {
                return;
            }
            const messageEl = document.createElement("div");
            messageEl.className = "chat-message";
            const author = document.createElement("span");
            author.className = "chat-author";
            author.textContent = "Assistant";
            const bubble = document.createElement("div");
            bubble.className = "chat-bubble";
            bubble.textContent = "Thinking…";
            messageEl.appendChild(author);
            messageEl.appendChild(bubble);
            this.chatWindow.appendChild(messageEl);
            this.typingIndicator = messageEl;
            this.chatWindow.scrollTop = this.chatWindow.scrollHeight;
        }

        hideTyping() {
            if (this.typingIndicator) {
                this.typingIndicator.remove();
                this.typingIndicator = null;
            }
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
            this.isSending = true;
            this.enableChat(true);
            this.showTyping();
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
                    this.addMessage("assistant", errorMessage, { store: false });
                    return;
                }
                this.hideTyping();
                this.addMessage("assistant", payload.response);
            } catch (error) {
                console.error("Chat request failed", error);
                this.board.showToast("Network error while chatting with Gemini.", "error");
                this.addMessage("assistant", "Network error while chatting with Gemini.", { store: false });
            } finally {
                this.isSending = false;
                this.hideTyping();
                this.enableChat(true);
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
        board.broadcast("video-source", "analysis", {
            platform: initialAnalysis.platform,
            url: initialAnalysis.url,
            objectives: initialAnalysis.objectives,
            result: initialAnalysis,
        });
    }
})();
