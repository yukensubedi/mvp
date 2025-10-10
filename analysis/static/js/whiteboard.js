(function () {
    "use strict";

    const canvas = document.getElementById("whiteboardCanvas");
    const connectionLayer = document.querySelector(".connection-layer");
    if (!canvas || !connectionLayer) {
        return;
    }

    const toastRegion = document.getElementById("toastRegion");
    const SVG_NS = "http://www.w3.org/2000/svg";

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
            this.stage = this.canvas.closest(".whiteboard-stage");
            this.nodes = new Map();
            this.connections = [];
            this.pendingConnection = null;
            this.hoveredTarget = null;
            this.connectionSequence = 0;
            this.pointerPosition = null;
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
            this.panelToggles = new Map();
            this.gridSize = 24;
            this.lastPayloads = new Map();
            this.connectionGroup =
                this.connectionLayer.querySelector(".connection-paths") ||
                document.createElementNS(SVG_NS, "g");
            if (!this.connectionGroup.classList.contains("connection-paths")) {
                this.connectionGroup.setAttribute("class", "connection-paths");
                this.connectionLayer.appendChild(this.connectionGroup);
            }
            this.connectionLabelGroup =
                this.connectionLayer.querySelector(".connection-labels") ||
                document.createElementNS(SVG_NS, "g");
            if (!this.connectionLabelGroup.classList.contains("connection-labels")) {
                this.connectionLabelGroup.setAttribute("class", "connection-labels");
                this.connectionLayer.appendChild(this.connectionLabelGroup);
            }
        }

        init() {
            this.canvas.querySelectorAll(".board-node").forEach((el) => {
                this.registerNode(el);
            });
            window.requestAnimationFrame(() => this.updateConnections());
            window.addEventListener("resize", () => this.updateConnections());
            window.addEventListener("pointermove", (event) => this._handlePointerMove(event));
            document.addEventListener(
                "pointerdown",
                (event) => this._handleGlobalPointerDown(event),
                true,
            );
            window.addEventListener("keydown", (event) => {
                if (event.key === "Escape") {
                    this.cancelPendingConnection();
                }
            });
            this.canvas.addEventListener("click", (event) => {
                if (this.pendingConnection && event.target === this.canvas) {
                    this.cancelPendingConnection();
                }
            });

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

            this._initPanelControls();
        }

        _initPanelControls() {
            if (!this.stage) {
                return;
            }
            const toggles = document.querySelectorAll("[data-panel-toggle]");
            toggles.forEach((button) => {
                const panel = button.dataset.panelToggle;
                if (!panel) {
                    return;
                }
                this.panelToggles.set(panel, button);
                button.addEventListener("click", () => {
                    this.togglePanel(panel);
                });
            });

            this._syncPanelToggles();
        }

        _syncPanelToggles() {
            if (!this.stage) {
                return;
            }
            this.panelToggles.forEach((button, panel) => {
                const isOpen = this.stage.classList.contains(`panel-open--${panel}`);
                button.setAttribute("aria-pressed", isOpen ? "true" : "false");
                button.classList.toggle("is-active", isOpen);
            });
        }

        togglePanel(panel) {
            if (!this.stage) {
                return;
            }
            const className = `panel-open--${panel}`;
            const shouldOpen = !this.stage.classList.contains(className);
            if (shouldOpen && window.matchMedia("(max-width: 991.98px)").matches) {
                this.panelToggles.forEach((_button, key) => {
                    if (key !== panel) {
                        this.setPanelState(key, false);
                    }
                });
            }
            this.setPanelState(panel, shouldOpen);
        }

        setPanelState(panel, isOpen) {
            if (!this.stage) {
                return;
            }
            const className = `panel-open--${panel}`;
            if (isOpen) {
                this.stage.classList.add(className);
            } else {
                this.stage.classList.remove(className);
            }
            const button = this.panelToggles.get(panel);
            if (button) {
                button.setAttribute("aria-pressed", isOpen ? "true" : "false");
                button.classList.toggle("is-active", isOpen);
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

        _createConnectionPath(isPending = false) {
            const path = document.createElementNS(SVG_NS, "path");
            path.classList.add("connection-path");
            if (isPending) {
                path.classList.add("is-pending");
            }
            path.setAttribute("stroke", "url(#connectionGradient)");
            path.setAttribute("marker-start", "url(#connectionDot)");
            path.setAttribute("marker-end", "url(#connectionArrow)");
            (this.connectionGroup || this.connectionLayer).appendChild(path);
            return path;
        }

        _createConnectionLabel(text) {
            const label = document.createElementNS(SVG_NS, "text");
            label.classList.add("connection-label");
            label.textContent = text;
            (this.connectionLabelGroup || this.connectionLayer).appendChild(label);
            return label;
        }

        beginConnection(node, event) {
            const port = node.outputPort;
            if (!port || node.isRemoved) {
                return;
            }
            event.preventDefault();
            if (this.pendingConnection) {
                this.cancelPendingConnection();
            }
            const path = this._createConnectionPath(true);
            const ghost = document.createElementNS(SVG_NS, "circle");
            ghost.classList.add("connection-ghost");
            ghost.setAttribute("r", "8");
            ghost.style.opacity = "0";
            (this.connectionGroup || this.connectionLayer).appendChild(ghost);
            this.pendingConnection = {
                from: node,
                path,
                ghost,
            };
            node.armOutput(true);
            this.pointerPosition = { clientX: event.clientX, clientY: event.clientY };
            this.hoveredTarget = null;
            this._setTargetableNodes(true, node);
            if (this.stage) {
                this.stage.classList.add("is-connecting");
            }
            this._updatePendingPath(event.clientX, event.clientY);
        }

        _handlePointerMove(event) {
            if (!this.pendingConnection) {
                return;
            }
            this.pointerPosition = { clientX: event.clientX, clientY: event.clientY };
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
            const ghost = this.pendingConnection.ghost;
            if (this.hoveredTarget) {
                const hoveredPosition = this.hoveredTarget.getPortPosition("input");
                if (hoveredPosition) {
                    this.pendingConnection.path.setAttribute(
                        "d",
                        cubicPath(start.x, start.y, hoveredPosition.x, hoveredPosition.y),
                    );
                    if (ghost) {
                        ghost.setAttribute("cx", hoveredPosition.x);
                        ghost.setAttribute("cy", hoveredPosition.y);
                        ghost.style.opacity = "1";
                    }
                    return;
                }
            }
            const pointerX = typeof clientX === "number" ? clientX : this.pointerPosition?.clientX;
            const pointerY = typeof clientY === "number" ? clientY : this.pointerPosition?.clientY;
            if (typeof pointerX !== "number" || typeof pointerY !== "number") {
                if (ghost) {
                    ghost.style.opacity = "0";
                }
                return;
            }
            const canvasRect = this.canvas.getBoundingClientRect();
            const targetX = pointerX - canvasRect.left;
            const targetY = pointerY - canvasRect.top;
            this.pendingConnection.path.setAttribute("d", cubicPath(start.x, start.y, targetX, targetY));
            if (ghost) {
                ghost.setAttribute("cx", targetX);
                ghost.setAttribute("cy", targetY);
                ghost.style.opacity = "1";
            }
        }

        _setTargetableNodes(state, excludeNode = null) {
            this.nodes.forEach((node) => {
                if (node === excludeNode || node.isRemoved || !node.inputPort) {
                    node.setTargetable(false);
                    return;
                }
                node.setTargetable(Boolean(state));
            });
        }

        _clearTargetableNodes() {
            this._setTargetableNodes(false);
        }

        _handleGlobalPointerDown(event) {
            if (!this.pendingConnection) {
                return;
            }
            if (event.target.closest(".node-port")) {
                return;
            }
            if (event.target.closest(".board-node")) {
                return;
            }
            if (event.target.closest(".whiteboard-panel") || event.target.closest("[data-panel-toggle]")) {
                return;
            }
            this.cancelPendingConnection();
        }

        setHoveredTarget(node) {
            if (!this.pendingConnection) {
                return;
            }
            if (
                this.hoveredTarget &&
                this.hoveredTarget !== node &&
                typeof this.hoveredTarget.setConnectionHover === "function"
            ) {
                this.hoveredTarget.setConnectionHover(false);
            }
            this.hoveredTarget = node;
            if (this.hoveredTarget && typeof this.hoveredTarget.setConnectionHover === "function") {
                this.hoveredTarget.setConnectionHover(true);
            }
            this._updatePendingPath(this.pointerPosition?.clientX ?? null, this.pointerPosition?.clientY ?? null);
        }

        clearHoveredTarget(node) {
            if (this.hoveredTarget !== node) {
                return;
            }
            if (this.hoveredTarget && typeof this.hoveredTarget.setConnectionHover === "function") {
                this.hoveredTarget.setConnectionHover(false);
            }
            this.hoveredTarget = null;
            this._updatePendingPath(this.pointerPosition?.clientX ?? null, this.pointerPosition?.clientY ?? null);
        }

        completeConnection(targetNode) {
            if (!this.pendingConnection) {
                return;
            }
            const { from, path, ghost } = this.pendingConnection;
            const sameNode = from.id === targetNode.id;
            from.armOutput(false);
            this.pendingConnection = null;
            this.hoveredTarget = null;
            this.pointerPosition = null;
            if (ghost) {
                ghost.remove();
            }
            this._clearTargetableNodes();
            if (this.stage) {
                this.stage.classList.remove("is-connecting");
            }
            if (targetNode && typeof targetNode.setConnectionHover === "function") {
                targetNode.setConnectionHover(false);
            }
            if (sameNode || targetNode.isRemoved || !targetNode.inputPort) {
                path.remove();
                return;
            }
            const exists = this.connections.some(
                (connection) => connection.from === from.id && connection.to === targetNode.id,
            );
            if (exists) {
                path.remove();
                this.showToast("Those blocks are already connected.", "info");
                return;
            }
            path.classList.remove("is-pending");
            const connectionId = `conn-${Date.now()}-${(this.connectionSequence += 1)}`;
            path.dataset.connectionId = connectionId;
            path.setAttribute("marker-end", "url(#connectionArrow)");
            path.addEventListener("click", (event) => {
                if (!(event.altKey || event.metaKey || event.ctrlKey)) {
                    return;
                }
                event.preventDefault();
                this.removeConnection(connectionId, true);
            });
            const labelText = `${from.getLabel()} → ${targetNode.getLabel()}`;
            const label = this._createConnectionLabel(labelText);
            label.dataset.connectionId = connectionId;
            label.addEventListener("click", (event) => {
                if (!(event.altKey || event.metaKey || event.ctrlKey)) {
                    return;
                }
                event.preventDefault();
                this.removeConnection(connectionId, true);
            });
            this.connections.push({ id: connectionId, from: from.id, to: targetNode.id, path, label });
            this.updateConnections();
            this._syncPortLinkState();
            this._deliverCachedPayload(from, targetNode);
            this.showToast(
                `Connected ${from.getLabel()} → ${targetNode.getLabel()} (Alt-click link to remove)`,
                "success",
            );
        }

        cancelPendingConnection() {
            if (!this.pendingConnection) {
                return;
            }
            const { from, path, ghost } = this.pendingConnection;
            if (path) {
                path.remove();
            }
            if (ghost) {
                ghost.remove();
            }
            if (from) {
                from.armOutput(false);
            }
            if (this.hoveredTarget && typeof this.hoveredTarget.setConnectionHover === "function") {
                this.hoveredTarget.setConnectionHover(false);
            }
            this.pendingConnection = null;
            this.hoveredTarget = null;
            this.pointerPosition = null;
            this._clearTargetableNodes();
            if (this.stage) {
                this.stage.classList.remove("is-connecting");
            }
        }

        updateConnections() {
            this.connections = this.connections.filter((connection) => {
                const fromNode = this.nodes.get(connection.from);
                const toNode = this.nodes.get(connection.to);
                if (!fromNode || !toNode || fromNode.isRemoved || toNode.isRemoved) {
                    connection.path.remove();
                    if (connection.label) {
                        connection.label.remove();
                    }
                    return false;
                }
                const start = fromNode.getPortPosition("output");
                const end = toNode.getPortPosition("input");
                if (!start || !end) {
                    connection.path.remove();
                    if (connection.label) {
                        connection.label.remove();
                    }
                    return false;
                }
                connection.path.setAttribute("d", cubicPath(start.x, start.y, end.x, end.y));
                if (connection.label) {
                    const midX = (start.x + end.x) / 2;
                    const midY = (start.y + end.y) / 2;
                    connection.label.setAttribute("x", midX);
                    connection.label.setAttribute("y", midY);
                }
                return true;
            });
            this._syncPortLinkState();
        }

        _syncPortLinkState() {
            const usage = new Map();
            this.connections.forEach((connection) => {
                const outputKey = `${connection.from}:output`;
                usage.set(outputKey, (usage.get(outputKey) || 0) + 1);
                const inputKey = `${connection.to}:input`;
                usage.set(inputKey, (usage.get(inputKey) || 0) + 1);
            });
            this.nodes.forEach((node) => {
                const outputCount = usage.get(`${node.id}:output`) || 0;
                const inputCount = usage.get(`${node.id}:input`) || 0;
                node.setPortLinked("output", outputCount > 0);
                node.setPortLinked("input", inputCount > 0);
            });
        }

        removeConnection(connectionId, notify = false) {
            const index = this.connections.findIndex((connection) => connection.id === connectionId);
            if (index === -1) {
                return;
            }
            const [connection] = this.connections.splice(index, 1);
            if (connection?.path) {
                connection.path.remove();
            }
            if (connection?.label) {
                connection.label.remove();
            }
            this.updateConnections();
            if (notify) {
                this.showToast("Connection removed", "info");
            }
        }

        send(fromId, eventName, payload) {
            this._cacheBroadcast(fromId, eventName, payload);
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
                    if (connection.label) {
                        connection.label.remove();
                    }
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
            this._clearTargetableNodes();
            this._syncPortLinkState();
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
            this.connections.forEach((connection) => {
                if (connection.to === node.id) {
                    const fromNode = this.nodes.get(connection.from);
                    if (fromNode) {
                        this._deliverCachedPayload(fromNode, node);
                    }
                }
            });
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

        snapValue(value, stepOverride = null) {
            const step = typeof stepOverride === "number" && stepOverride > 0 ? stepOverride : this.gridSize;
            if (!step) {
                return value;
            }
            return Math.round(value / step) * step;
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

        _cacheBroadcast(sourceId, eventName, payload) {
            if (!sourceId || !payload) {
                return;
            }
            if (eventName !== "analysis:complete" && eventName !== "analysis:insights") {
                return;
            }
            this.lastPayloads.set(sourceId, { eventName, payload });
        }

        _deliverCachedPayload(fromNodeOrId, targetNode) {
            const fromId = typeof fromNodeOrId === "string" ? fromNodeOrId : fromNodeOrId?.id;
            if (!fromId || !targetNode || typeof targetNode.receive !== "function") {
                return;
            }
            const cached = this.lastPayloads.get(fromId);
            if (!cached) {
                return;
            }
            targetNode.receive(cached.eventName, cached.payload);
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
            this._cacheBroadcast(sourceId, "analysis:complete", payload);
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
            this._cacheBroadcast("video-source", "analysis:complete", payload);
            const insights = this.nodes.get("gemini-insights");
            if (insights && typeof insights.receive === "function") {
                this._cacheBroadcast("gemini-insights", "analysis:insights", payload);
                insights.receive("analysis:insights", payload);
            }
            const chat = this.nodes.get("conversation-hub");
            if (chat && typeof chat.receive === "function") {
                this._cacheBroadcast("conversation-hub", "analysis:insights", payload);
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
            this.resizeHandle = element.querySelector('[data-role="resize-handle"]');
            this.resizeConfig = {
                minWidth: Number.parseFloat(element.dataset.minWidth) || 260,
                maxWidth: Number.parseFloat(element.dataset.maxWidth) || 680,
                minHeight: Number.parseFloat(element.dataset.minHeight) || 260,
                maxHeight: Number.parseFloat(element.dataset.maxHeight) || 720,
            };
            this.defaultSize = {
                width: Number.parseFloat(element.dataset.defaultWidth) || null,
                height: Number.parseFloat(element.dataset.defaultHeight) || null,
            };
            this._resizeState = null;
            if (Number.isFinite(this.defaultSize.width)) {
                this.element.style.setProperty("--node-width", `${this.defaultSize.width}px`);
            }
            if (Number.isFinite(this.defaultSize.height)) {
                this.element.style.setProperty("--node-height", `${this.defaultSize.height}px`);
                this.element.classList.add("has-height");
            }
            this._initDragging();
            this._initPorts();
            this._initRemoval();
            this._initResize();
            this._syncHeightClass();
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
                this.inputPort.addEventListener("pointerenter", () => {
                    this.board.setHoveredTarget(this);
                });
                this.inputPort.addEventListener("pointerleave", () => {
                    this.board.clearHoveredTarget(this);
                });
                this.inputPort.addEventListener("pointerup", (event) => {
                    event.preventDefault();
                    this.board.completeConnection(this);
                });
                this.inputPort.addEventListener("click", (event) => {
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

        _initResize() {
            if (!this.resizeHandle) {
                return;
            }
            this.resizeHandle.addEventListener("pointerdown", (event) => {
                if (event.button && event.button !== 0) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                const { width, height } = this.getSize();
                const axis = event.shiftKey ? "width" : event.altKey ? "height" : "both";
                this.resizeHandle.setPointerCapture(event.pointerId);
                this.element.classList.add("is-resizing");
                this._resizeState = {
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                    baseWidth: width,
                    baseHeight: height,
                    axis,
                };
            });
            this.resizeHandle.addEventListener("pointermove", (event) => {
                if (!this._resizeState || event.pointerId !== this._resizeState.pointerId) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                const dx = event.clientX - this._resizeState.startX;
                const dy = event.clientY - this._resizeState.startY;
                const axis = this._resizeState.axis;
                const width = axis === "height" ? null : this._resizeState.baseWidth + dx;
                const height = axis === "width" ? null : this._resizeState.baseHeight + dy;
                this.setSize(width, height);
                this.board.updateConnections();
            });
            const finishResize = () => {
                if (!this._resizeState) {
                    return;
                }
                this.element.classList.remove("is-resizing");
                this._resizeState = null;
                this._syncHeightClass();
                this.board.updateConnections();
            };
            this.resizeHandle.addEventListener("pointerup", (event) => {
                if (!this._resizeState || event.pointerId !== this._resizeState.pointerId) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                this.resizeHandle.releasePointerCapture(event.pointerId);
                finishResize();
            });
            this.resizeHandle.addEventListener("lostpointercapture", finishResize);
            this.resizeHandle.addEventListener("dblclick", (event) => {
                event.preventDefault();
                event.stopPropagation();
                this.resetSize();
            });
        }

        getPosition() {
            const style = this.element.style;
            const x = parseFloat(style.getPropertyValue("--node-x") || "0");
            const y = parseFloat(style.getPropertyValue("--node-y") || "0");
            return { x, y };
        }

        getSize() {
            const rect = this.element.getBoundingClientRect();
            return {
                width: rect.width,
                height: rect.height,
            };
        }

        setSize(width, height) {
            const config = this.resizeConfig || {};
            const dimensions = this.board.getCanvasDimensions();
            const position = this.getPosition();
            const snapStep = Math.max(Math.round(this.board.gridSize / 2), 12);
            if (typeof width === "number" && Number.isFinite(width)) {
                const clampedWidth = Math.max(
                    config.minWidth || 220,
                    Math.min(width, config.maxWidth || 720),
                );
                const availableWidth = dimensions.width - position.x;
                let nextWidth = clampedWidth;
                if (Number.isFinite(availableWidth) && availableWidth > 0) {
                    nextWidth = Math.min(nextWidth, availableWidth);
                }
                const snappedWidth = this.board.snapValue(nextWidth, snapStep);
                this.element.style.setProperty("--node-width", `${snappedWidth}px`);
            }
            if (typeof height === "number" && Number.isFinite(height)) {
                const clampedHeight = Math.max(
                    config.minHeight || 220,
                    Math.min(height, config.maxHeight || 720),
                );
                const availableHeight = dimensions.height - position.y;
                let nextHeight = clampedHeight;
                if (Number.isFinite(availableHeight) && availableHeight > 0) {
                    nextHeight = Math.min(nextHeight, availableHeight);
                }
                const snappedHeight = this.board.snapValue(nextHeight, snapStep);
                this.element.style.setProperty("--node-height", `${snappedHeight}px`);
                this.element.classList.add("has-height");
            }
            this._syncHeightClass();
        }

        resetSize() {
            if (Number.isFinite(this.defaultSize.width)) {
                this.element.style.setProperty("--node-width", `${this.defaultSize.width}px`);
            } else {
                this.element.style.removeProperty("--node-width");
            }
            if (Number.isFinite(this.defaultSize.height)) {
                this.element.style.setProperty("--node-height", `${this.defaultSize.height}px`);
                this.element.classList.add("has-height");
            } else {
                this.element.style.removeProperty("--node-height");
                this.element.classList.remove("has-height");
            }
            this._syncHeightClass();
            this.board.updateConnections();
        }

        _syncHeightClass() {
            const explicitHeight = this.element.style.getPropertyValue("--node-height");
            if (explicitHeight) {
                this.element.classList.add("has-height");
            } else if (!Number.isFinite(this.defaultSize.height)) {
                this.element.classList.remove("has-height");
            }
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

        setTargetable(state) {
            if (this.inputPort) {
                this.inputPort.classList.toggle("is-targetable", Boolean(state));
            }
            this.element.classList.toggle("is-targetable", Boolean(state));
        }

        setPortLinked(portType, state) {
            const port = portType === "output" ? this.outputPort : this.inputPort;
            if (port) {
                port.classList.toggle("is-linked", Boolean(state));
            }
        }

        setConnectionHover(state) {
            if (this.inputPort) {
                this.inputPort.classList.toggle("is-hovered", Boolean(state));
            }
            this.element.classList.toggle("is-hovered", Boolean(state));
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
            this.metadataEl = element.querySelector('[data-role="video-summary"]');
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
            if (this.metadataEl) {
                const summary = this._formatMetadata(result.metadata);
                if (summary) {
                    this.metadataEl.textContent = summary;
                    this.metadataEl.classList.remove("d-none");
                } else {
                    this.metadataEl.textContent = "";
                    this.metadataEl.classList.add("d-none");
                }
            }
        }

        _formatMetadata(metadata) {
            if (!metadata) {
                return "";
            }
            const pieces = [];
            if (metadata.title) {
                pieces.push(`“${metadata.title}”`);
            }
            if (metadata.author) {
                pieces.push(`by ${metadata.author}`);
            }
            if (metadata.keywords && metadata.keywords.length) {
                pieces.push(`Topics: ${metadata.keywords.slice(0, 4).join(", ")}`);
            }
            if (!pieces.length && metadata.description) {
                pieces.push(metadata.description.slice(0, 160));
            }
            return pieces.join(" • ");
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
            this.isEnabled = false;
            this.isSending = false;
            this.typingIndicator = null;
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
                    metadata: payload?.result?.metadata || null,
                };
                this.history = [];
                this.isSending = false;
                this.enableChat(true);
                this.hideTypingIndicator();
                if (this.chatWindow) {
                    this.chatWindow.innerHTML = "";
                }
                const result = payload?.result;
                if (result && result.raw_response) {
                    const intro = this._buildIntroMessage(result);
                    this.addMessage("assistant", intro || result.raw_response);
                } else {
                    this.addMessage(
                        "assistant",
                        "Insights are ready. Ask a question to explore experiments or messaging tweaks.",
                        { store: false },
                    );
                }
            }
        }

        enableChat(state) {
            this.isEnabled = state;
            this._updateChatControls();
        }

        _buildIntroMessage(result) {
            if (!result) {
                return "";
            }
            const metadata = result.metadata || this.context?.metadata;
            const pieces = [];
            if (metadata?.title) {
                const creator = metadata.author ? ` by ${metadata.author}` : "";
                pieces.push(`Analyzing “${metadata.title}”${creator}.`);
            }
            if (result.highlights && result.highlights.length) {
                pieces.push(`What worked: ${result.highlights.slice(0, 2).join(" · ")}.`);
            }
            if (result.recommendations && result.recommendations.length) {
                pieces.push(
                    `Next experiments: ${result.recommendations
                        .slice(0, 3)
                        .join(" · ")}.`,
                );
            }
            if (!pieces.length && result.raw_response) {
                return result.raw_response;
            }
            return pieces.join(" ");
        }

        _updateChatControls() {
            const shouldDisable = !this.isEnabled || this.isSending;
            if (this.chatInput) {
                this.chatInput.disabled = shouldDisable;
            }
            if (this.chatForm) {
                const submit = this.chatForm.querySelector("button[type='submit']");
                if (submit) {
                    submit.disabled = shouldDisable;
                }
            }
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

        showTypingIndicator() {
            if (!this.chatWindow || this.typingIndicator) {
                return;
            }
            const messageEl = document.createElement("div");
            messageEl.className = "chat-message is-typing";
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

        hideTypingIndicator() {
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
            this._updateChatControls();
            this.showTypingIndicator();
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
                this.hideTypingIndicator();
                this.addMessage("assistant", payload.response);
            } catch (error) {
                console.error("Chat request failed", error);
                this.board.showToast("Network error while chatting with Gemini.", "error");
                this.addMessage("assistant", "Network error while chatting with Gemini.", { store: false });
            } finally {
                this.isSending = false;
                this.hideTypingIndicator();
                this._updateChatControls();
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
