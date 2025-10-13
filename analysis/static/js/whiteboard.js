(() => {
    const canvas = document.getElementById("whiteboardCanvas");
    const connectionLayer = document.getElementById("connectionLayer");
    const connectionsGroup = connectionLayer?.querySelector('[data-role="connections"]');
    const toastRegion = document.getElementById("toastRegion");
    if (!canvas || !connectionLayer || !connectionsGroup) {
        return;
    }

    const SVG_NS = "http://www.w3.org/2000/svg";

    function getCsrfToken() {
        const cookie = document.cookie
            .split(";")
            .map((part) => part.trim())
            .find((part) => part.startsWith("csrftoken="));
        if (cookie) {
            return decodeURIComponent(cookie.split("=")[1]);
        }
        const fallback = document.querySelector("input[name='csrfmiddlewaretoken']");
        return fallback?.value || "";
    }

    function readJSON(scriptId, fallback) {
        const script = document.getElementById(scriptId);
        if (!script) {
            return fallback;
        }
        try {
            return JSON.parse(script.textContent || "null");
        } catch (error) {
            console.warn("Failed to parse JSON payload", scriptId, error);
            return fallback;
        }
    }

    function cubicPath(startX, startY, endX, endY) {
        const deltaX = Math.max(Math.abs(endX - startX), 48);
        const handle = Math.min(deltaX * 0.55, 160);
        const c1x = startX + handle;
        const c1y = startY;
        const c2x = endX - handle;
        const c2y = endY;
        return `M ${startX} ${startY} C ${c1x} ${c1y} ${c2x} ${c2y} ${endX} ${endY}`;
    }

    function formatTimestamp(isoString) {
        if (!isoString) {
            return "";
        }
        const date = new Date(isoString);
        if (Number.isNaN(date.getTime())) {
            return "";
        }
        return date.toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
        });
    }

    class Whiteboard {
        constructor(canvasEl, svgEl, groupEl, toastEl) {
            this.canvas = canvasEl;
            this.svg = svgEl;
            this.group = groupEl;
            this.toastRegion = toastEl;
            this.csrfToken = getCsrfToken();
            this.nodes = new Map();
            this.connections = [];
            this.pendingConnection = null;
            this.hoverTarget = null;
            this.activeOutput = null;
            this.cachedPayloads = new Map();
            this.defaultConnections = [];
            this.endpoints = {
                analyze: this.canvas.dataset.analyzeUrl,
                chat: this.canvas.dataset.chatUrl,
            };
            this.metrics = readJSON("metrics-data", {
                total_runs: 0,
                avg_confidence: 0,
                top_platform: { label: "—", count: 0 },
            });
            this.history = readJSON("history-data", []);
            this.scrollContainers = [];
            this._handlePointerMove = (event) => this._onPointerMove(event);
            this._handlePointerUp = (event) => this._onPointerUp(event);
            this._handleMouseMove = (event) => this._onMouseMove(event);
            this._handleKeyDown = (event) => this._onKeyDown(event);
            this._handleScroll = () => this.updateConnections();
        }

        init() {
            this.canvas.querySelectorAll(".board-node").forEach((element) => {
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
            });

            this.updateSvgSize();
            window.addEventListener("resize", () => {
                this.updateSvgSize();
                this.updateConnections();
            });
            document.addEventListener("pointermove", this._handlePointerMove);
            document.addEventListener("pointerup", this._handlePointerUp);
            document.addEventListener("mousemove", this._handleMouseMove);
            document.addEventListener("keydown", this._handleKeyDown);
            const scrollContainers = [
                this.canvas,
                this.canvas.parentElement,
                this.canvas.closest(".whiteboard-surface"),
            ].filter(Boolean);
            this.scrollContainers = scrollContainers;
            this.scrollContainers.forEach((element) => {
                element.addEventListener(
                    "scroll",
                    this._handleScroll,
                    { passive: true },
                );
            });

            this.renderMetrics();
            this.renderHistory();

            this.defaultConnections = [
                { from: "video-source", to: "gemini-insights" },
                { from: "gemini-insights", to: "conversation-hub" },
            ];
            this.seedDefaultConnections();
            this.setupToolbar();
            this.updateConnections();

            const initial = readJSON("initial-analysis", null);
            if (initial) {
                const payload = {
                    platform: initial.platform,
                    url: initial.url,
                    objectives: initial.objectives,
                    result: {
                        highlights: initial.highlights || [],
                        recommendations: initial.recommendations || [],
                        confidence: initial.confidence || null,
                        raw_response: initial.raw_response || "",
                        metadata: initial.metadata || null,
                    },
                };
                this.cachedPayloads.set("video-source", payload);
                this.broadcast("video-source", payload);
            }
        }

        destroy() {
            document.removeEventListener("pointermove", this._handlePointerMove);
            document.removeEventListener("pointerup", this._handlePointerUp);
            document.removeEventListener("mousemove", this._handleMouseMove);
            document.removeEventListener("keydown", this._handleKeyDown);
            this.scrollContainers.forEach((element) => {
                element.removeEventListener("scroll", this._handleScroll);
            });
            this.scrollContainers = [];
        }

        setupToolbar() {
            const toolbar = document.querySelector('[data-role="board-actions"]');
            if (!toolbar) {
                return;
            }
            const bind = (action, handler) => {
                const button = toolbar.querySelector(`[data-action="${action}"]`);
                if (!button) {
                    return;
                }
                button.addEventListener("click", (event) => {
                    event.preventDefault();
                    handler();
                });
            };
            bind("reset-layout", () => {
                this.resetLayout();
                this.showToast("info", "Layout reset to its starting positions.");
            });
            bind("clear-connections", () => {
                this.clearConnections();
                this.showToast("warning", "All connections removed.");
            });
            bind("restore-default", () => {
                this.restoreDefaultFlow();
            });
        }

        seedDefaultConnections() {
            this.defaultConnections.forEach((link) => {
                this.createConnection(link.from, link.to);
            });
        }

        clearConnections() {
            if (this.pendingConnection) {
                this.cancelPendingConnection();
            }
            this.connections.forEach((connection) => connection.path.remove());
            this.connections = [];
            this._refreshPortStates();
            this.updateConnections();
        }

        resetLayout() {
            this.nodes.forEach((node) => {
                if (typeof node.resetPosition === "function") {
                    node.resetPosition();
                }
            });
            this.updateConnections();
        }

        restoreDefaultFlow() {
            this.resetLayout();
            this.clearConnections();
            this.seedDefaultConnections();
            this.updateConnections();
            this.showToast("success", "Default analysis flow restored.");
        }

        updateSvgSize() {
            const width = this.canvas.offsetWidth;
            const height = this.canvas.offsetHeight;
            this.svg.setAttribute("width", width);
            this.svg.setAttribute("height", height);
            this.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
        }

        getCanvasOffset() {
            const rect = this.canvas.getBoundingClientRect();
            return {
                left: rect.left + window.scrollX,
                top: rect.top + window.scrollY,
            };
        }

        beginConnection(node, event) {
            if (!node.outputPort) {
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            this.cancelPendingConnection();
            const path = this._createPath(true);
            this.pendingConnection = {
                from: node,
                path,
            };
            this.activeOutput = node.outputPort;
            this.activeOutput.classList.add("is-active");
            this.canvas.classList.add("is-connecting");
            this._updatePendingPath(event.pageX, event.pageY);
        }

        finishConnection(targetNode) {
            if (!this.pendingConnection || !targetNode || targetNode === this.pendingConnection.from) {
                return;
            }
            this.createConnection(this.pendingConnection.from.id, targetNode.id);
            this.cancelPendingConnection();
        }

        detachNode(nodeId) {
            this._removeConnectionsTo(nodeId);
            this.updateConnections();
        }

        setHoverPort(node) {
            if (this.hoverTarget && this.hoverTarget !== node) {
                this.clearHoverPort(this.hoverTarget);
            }
            this.hoverTarget = node;
            if (node.inputPort) {
                node.inputPort.classList.add("is-hover");
            }
        }

        clearHoverPort(node) {
            if (!node) {
                return;
            }
            if (node.inputPort) {
                node.inputPort.classList.remove("is-hover");
            }
            if (this.hoverTarget === node) {
                this.hoverTarget = null;
            }
        }

        cancelPendingConnection() {
            if (this.pendingConnection) {
                this.pendingConnection.path.remove();
                this.pendingConnection = null;
            }
            if (this.activeOutput) {
                this.activeOutput.classList.remove("is-active");
                this.activeOutput = null;
            }
            if (this.hoverTarget) {
                this.clearHoverPort(this.hoverTarget);
            }
            this.canvas.classList.remove("is-connecting");
        }

        createConnection(fromId, toId) {
            if (fromId === toId) {
                return null;
            }
            if (this.connections.some((connection) => connection.from === fromId && connection.to === toId)) {
                return null;
            }
            const fromNode = this.nodes.get(fromId);
            const toNode = this.nodes.get(toId);
            if (!fromNode || !toNode) {
                return null;
            }
            const path = this._createPath(false);
            path.dataset.from = fromId;
            path.dataset.to = toId;
            path.addEventListener("dblclick", () => this.removeConnection(path));
            path.addEventListener("pointerdown", (event) => {
                if (event.button === 0 && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    this.removeConnection(path);
                }
            });
            this.connections.push({ from: fromId, to: toId, path });
            path.classList.add("is-active");
            window.setTimeout(() => path.classList.remove("is-active"), 600);
            this._refreshPortStates();
            this.updateConnections();
            const cached = this.cachedPayloads.get(fromId);
            if (cached && toNode.receive) {
                const result = toNode.receive(cached, fromId);
                if (result !== false) {
                    const nextPayload = result === undefined ? cached : result;
                    this.cachedPayloads.set(toNode.id, nextPayload);
                }
            }
            return path;
        }

        removeConnection(path) {
            this.connections = this.connections.filter((connection) => connection.path !== path);
            path.remove();
            this._refreshPortStates();
            this.updateConnections();
        }

        updateConnections() {
            this.connections.forEach((connection) => {
                const fromNode = this.nodes.get(connection.from);
                const toNode = this.nodes.get(connection.to);
                if (!fromNode || !toNode) {
                    return;
                }
                const fromPoint = this._getPortPosition(fromNode.outputPort);
                const toPoint = this._getPortPosition(toNode.inputPort);
                if (!fromPoint || !toPoint) {
                    return;
                }
                connection.path.setAttribute("d", cubicPath(fromPoint.x, fromPoint.y, toPoint.x, toPoint.y));
            });
        }

        broadcast(fromId, payload) {
            this.cachedPayloads.set(fromId, payload);
            const visited = new Set([fromId]);
            this._broadcast(fromId, payload, visited);
        }

        _broadcast(currentId, payload, visited) {
            this.connections
                .filter((connection) => connection.from === currentId)
                .forEach((connection) => {
                    const target = this.nodes.get(connection.to);
                    if (!target) {
                        return;
                    }
                    let nextPayload = payload;
                    if (target.receive) {
                        const response = target.receive(payload, currentId);
                        if (response === false) {
                            this.cachedPayloads.set(target.id, payload);
                            return;
                        }
                        if (response !== undefined) {
                            nextPayload = response;
                        }
                    }
                    this.cachedPayloads.set(target.id, nextPayload);
                    if (!visited.has(target.id)) {
                        visited.add(target.id);
                        this._broadcast(target.id, nextPayload, visited);
                    }
                });
        }

        _createPath(isPending) {
            const path = document.createElementNS(SVG_NS, "path");
            path.classList.add("board-connection");
            if (isPending) {
                path.classList.add("is-pending");
            }
            path.setAttribute("marker-end", "url(#boardArrowhead)");
            this.group.appendChild(path);
            return path;
        }

        _getPortPosition(port) {
            if (!port) {
                return null;
            }
            const rect = port.getBoundingClientRect();
            const offset = this.getCanvasOffset();
            return {
                x: rect.left + rect.width / 2 + window.scrollX - offset.left,
                y: rect.top + rect.height / 2 + window.scrollY - offset.top,
            };
        }

        _onPointerMove(event) {
            if (!this.pendingConnection) {
                return;
            }
            this._updatePendingPath(event.pageX, event.pageY);
        }

        _onPointerUp() {
            if (!this.pendingConnection) {
                return;
            }
            if (this.hoverTarget && this.hoverTarget !== this.pendingConnection.from) {
                this.finishConnection(this.hoverTarget);
            }
            this.cancelPendingConnection();
        }

        _onMouseMove(event) {
            if (!this.pendingConnection) {
                return;
            }
            this._updatePendingPath(event.pageX, event.pageY);
        }

        _onKeyDown(event) {
            if (event.key === "Escape" && this.pendingConnection) {
                this.cancelPendingConnection();
            }
        }

        _updatePendingPath(pageX, pageY) {
            if (!this.pendingConnection) {
                return;
            }
            const fromNode = this.pendingConnection.from;
            const fromPoint = this._getPortPosition(fromNode.outputPort);
            if (!fromPoint) {
                return;
            }
            let toPoint;
            if (this.hoverTarget && this.hoverTarget.inputPort) {
                toPoint = this._getPortPosition(this.hoverTarget.inputPort);
            } else {
                const offset = this.getCanvasOffset();
                toPoint = {
                    x: pageX - offset.left,
                    y: pageY - offset.top,
                };
            }
            this.pendingConnection.path.setAttribute("d", cubicPath(fromPoint.x, fromPoint.y, toPoint.x, toPoint.y));
        }

        _removeConnectionsTo(toId) {
            const toRemove = this.connections.filter((connection) => connection.to === toId);
            if (!toRemove.length) {
                return;
            }
            this.connections = this.connections.filter((connection) => connection.to !== toId);
            toRemove.forEach((connection) => connection.path.remove());
            this._refreshPortStates();
        }

        _refreshPortStates() {
            this.nodes.forEach((node) => {
                if (node.inputPort) {
                    node.inputPort.classList.remove("is-linked");
                }
                if (node.outputPort) {
                    node.outputPort.classList.remove("is-linked");
                }
            });
            this.connections.forEach((connection) => {
                const fromNode = this.nodes.get(connection.from);
                const toNode = this.nodes.get(connection.to);
                if (fromNode?.outputPort) {
                    fromNode.outputPort.classList.add("is-linked");
                }
                if (toNode?.inputPort) {
                    toNode.inputPort.classList.add("is-linked");
                }
            });
        }

        updateMetrics(metrics) {
            this.metrics = metrics;
            this.renderMetrics();
        }

        renderMetrics() {
            const totalEl = document.querySelector('[data-role="metric-total"]');
            const confidenceEl = document.querySelector('[data-role="metric-confidence"]');
            const platformEl = document.querySelector('[data-role="metric-platform"]');
            const platformCountEl = document.querySelector('[data-role="metric-platform-count"]');
            if (totalEl) {
                totalEl.textContent = this.metrics.total_runs ?? 0;
            }
            if (confidenceEl) {
                const confidence = this.metrics.avg_confidence ?? 0;
                confidenceEl.textContent = Number.isFinite(confidence) ? confidence.toFixed(2) : "0.00";
            }
            if (platformEl) {
                platformEl.textContent = this.metrics.top_platform?.label ?? "—";
            }
            if (platformCountEl) {
                const count = this.metrics.top_platform?.count ?? 0;
                platformCountEl.textContent = `${count} recent runs`;
            }
        }

        pushHistory(logEntry) {
            const entry = {
                platform: logEntry.platform_display || logEntry.platform || "—",
                url: logEntry.url || "",
                confidence: typeof logEntry.confidence === "number" ? logEntry.confidence : Number(logEntry.confidence) || 0,
                created_at: logEntry.created_at || new Date().toISOString(),
            };
            this.history = [entry, ...this.history].slice(0, 8);
            this.renderHistory();
        }

        renderHistory() {
            let container = document.querySelector('[data-role="history-list"]');
            if (!container) {
                const sidebarSections = document.querySelectorAll(".whiteboard-sidebar .sidebar-section");
                const targetSection = sidebarSections[sidebarSections.length - 1];
                if (!targetSection) {
                    return;
                }
                targetSection.querySelectorAll("p.text-muted").forEach((element) => element.remove());
                container = document.createElement("div");
                container.className = "history-list";
                container.dataset.role = "history-list";
                targetSection.appendChild(container);
            }
            container.innerHTML = "";
            this.history.forEach((item) => {
                const card = document.createElement("div");
                card.className = "history-item";
                const platform = document.createElement("div");
                platform.className = "history-platform";
                platform.textContent = item.platform;
                const meta = document.createElement("div");
                meta.className = "history-meta";
                meta.textContent = formatTimestamp(item.created_at);
                const url = document.createElement("div");
                url.className = "history-url";
                url.textContent = item.url;
                const confidence = document.createElement("div");
                confidence.className = "history-confidence";
                confidence.textContent = `Confidence: ${Number(item.confidence || 0).toFixed(2)}`;
                card.append(platform, meta, url, confidence);
                container.appendChild(card);
            });
        }

        showToast(level, message) {
            if (!this.toastRegion) {
                return;
            }
            const toast = document.createElement("div");
            toast.className = `toast-message toast-message--${level}`;
            toast.textContent = message;
            this.toastRegion.appendChild(toast);
            requestAnimationFrame(() => {
                toast.classList.add("is-visible");
            });
            setTimeout(() => {
                toast.classList.remove("is-visible");
                toast.addEventListener(
                    "transitionend",
                    () => {
                        toast.remove();
                    },
                    { once: true },
                );
            }, 3200);
        }
    }

    class BoardNode {
        constructor(board, element) {
            this.board = board;
            this.element = element;
            this.id = element.dataset.nodeId;
            this.type = element.dataset.nodeType;
            this.inputPort = element.querySelector('[data-port="input"]');
            this.outputPort = element.querySelector('[data-port="output"]');
            this.header = element.querySelector(".node-header");
            this.dragging = false;
            this.dragOffset = { x: 0, y: 0 };
            const parsePosition = (value, fallback) => {
                const parsed = Number.parseFloat(value);
                return Number.isFinite(parsed) ? parsed : fallback;
            };
            const fallbackLeft = Number.isFinite(element.offsetLeft) ? element.offsetLeft : 0;
            const fallbackTop = Number.isFinite(element.offsetTop) ? element.offsetTop : 0;
            this.initialPosition = {
                x: parsePosition(element.dataset.initialX ?? element.style.left, fallbackLeft),
                y: parsePosition(element.dataset.initialY ?? element.style.top, fallbackTop),
            };
            this._onDragMove = (event) => this._handleDragMove(event);
            this._onDragEnd = (event) => this._handleDragEnd(event);

            if (this.header) {
                this.header.addEventListener("pointerdown", (event) => this._handleDragStart(event));
            }
            if (this.outputPort) {
                this.outputPort.addEventListener("pointerdown", (event) => this.board.beginConnection(this, event));
            }
            if (this.inputPort) {
                this.inputPort.addEventListener("pointerenter", () => this.board.setHoverPort(this));
                this.inputPort.addEventListener("pointerleave", () => this.board.clearHoverPort(this));
                this.inputPort.addEventListener("pointerdown", (event) => this._handleInputPointerDown(event));
                this.inputPort.addEventListener("click", (event) => {
                    if (this.board.pendingConnection) {
                        event.preventDefault();
                    }
                });
            }
        }

        _handleDragStart(event) {
            if (event.button !== 0) {
                return;
            }
            event.preventDefault();
            this.dragging = true;
            const rect = this.element.getBoundingClientRect();
            this.dragOffset = {
                x: event.clientX - rect.left,
                y: event.clientY - rect.top,
            };
            this.element.classList.add("is-dragging");
            this.element.style.zIndex = "100";
            this.element.setPointerCapture(event.pointerId);
            this.element.addEventListener("pointermove", this._onDragMove);
            this.element.addEventListener("pointerup", this._onDragEnd);
        }

        _handleDragMove(event) {
            if (!this.dragging) {
                return;
            }
            event.preventDefault();
            const canvasRect = this.board.canvas.getBoundingClientRect();
            const canvasLeft = canvasRect.left + window.scrollX;
            const canvasTop = canvasRect.top + window.scrollY;
            let nextLeft = event.pageX - canvasLeft - this.dragOffset.x;
            let nextTop = event.pageY - canvasTop - this.dragOffset.y;
            const maxLeft = this.board.canvas.clientWidth - this.element.offsetWidth;
            const maxTop = this.board.canvas.clientHeight - this.element.offsetHeight;
            nextLeft = Math.max(16, Math.min(maxLeft - 16, nextLeft));
            nextTop = Math.max(16, Math.min(maxTop - 16, nextTop));
            this.element.style.left = `${nextLeft}px`;
            this.element.style.top = `${nextTop}px`;
            this.board.updateConnections();
        }

        _handleDragEnd(event) {
            if (!this.dragging) {
                return;
            }
            this.dragging = false;
            this.element.classList.remove("is-dragging");
            this.element.style.zIndex = "";
            this.element.releasePointerCapture(event.pointerId);
            this.element.removeEventListener("pointermove", this._onDragMove);
            this.element.removeEventListener("pointerup", this._onDragEnd);
            this.board.updateConnections();
        }

        _handleInputPointerDown(event) {
            if (event.button !== 0) {
                return;
            }
            if (event.metaKey || event.ctrlKey) {
                event.preventDefault();
                this.board.detachNode(this.id);
                return;
            }
            if (!this.board.pendingConnection) {
                return;
            }
            event.preventDefault();
            this.board.finishConnection(this);
        }

        receive() {
            return undefined;
        }

        resetPosition() {
            if (Number.isFinite(this.initialPosition.x)) {
                this.element.style.left = `${this.initialPosition.x}px`;
            }
            if (Number.isFinite(this.initialPosition.y)) {
                this.element.style.top = `${this.initialPosition.y}px`;
            }
        }
    }

    class VideoNode extends BoardNode {
        constructor(board, element) {
            super(board, element);
            this.form = element.querySelector("form");
            this.submitButton = this.form?.querySelector('button[type="submit"]');
            this.statusChip = element.querySelector('[data-role="status"]');
            this.statusCopy = element.querySelector('[data-role="status-copy"]');
            if (this.form) {
                this.form.addEventListener("submit", (event) => {
                    event.preventDefault();
                    this._submit();
                });
            }
        }

        setStatus(text) {
            if (this.statusChip) {
                this.statusChip.textContent = text;
            }
            if (this.statusCopy) {
                this.statusCopy.textContent = text;
            }
        }

        setBusy(isBusy) {
            if (this.submitButton) {
                this.submitButton.disabled = isBusy;
                this.submitButton.textContent = isBusy ? "Analyzing…" : "Analyze";
            }
        }

        async _submit() {
            if (!this.form) {
                return;
            }
            const formData = new FormData(this.form);
            this.setBusy(true);
            this.setStatus("Analyzing");
            try {
                const response = await fetch(this.board.endpoints.analyze, {
                    method: "POST",
                    headers: {
                        "X-CSRFToken": this.board.csrfToken,
                    },
                    body: formData,
                });
                const data = await response.json();
                if (!response.ok || !data.ok) {
                    const message = data.error || this._extractErrors(data.errors) || "Analysis failed.";
                    this.board.showToast("danger", message);
                    this.setStatus("Error");
                    return;
                }
                this.setStatus("Complete");
                this.board.showToast("success", "Analysis ready.");
                const payload = data.payload;
                this.board.updateMetrics(payload.metrics);
                this.board.pushHistory(payload.log);
                this.board.broadcast(this.id, payload);
            } catch (error) {
                console.error("Analysis request failed", error);
                this.board.showToast("danger", "Unable to reach the analysis service.");
                this.setStatus("Error");
            } finally {
                this.setBusy(false);
            }
        }

        _extractErrors(errors) {
            if (!errors) {
                return "";
            }
            const entries = Object.values(errors)
                .flat()
                .map((item) => String(item).trim())
                .filter(Boolean);
            return entries[0] || "";
        }
    }

    class InsightsNode extends BoardNode {
        constructor(board, element) {
            super(board, element);
            this.placeholder = element.querySelector('[data-role="insight-placeholder"]');
            this.content = element.querySelector('[data-role="insight-content"]');
            this.highlights = element.querySelector('[data-role="highlights"]');
            this.recommendations = element.querySelector('[data-role="recommendations"]');
            this.confidence = element.querySelector('[data-role="confidence"]');
            this.rawResponse = element.querySelector('[data-role="raw-response"]');
            this.summary = element.querySelector('[data-role="video-summary"]');
        }

        receive(payload) {
            if (!payload || !payload.result) {
                return false;
            }
            if (this.placeholder) {
                this.placeholder.classList.add("d-none");
            }
            if (this.content) {
                this.content.classList.remove("d-none");
            }
            const { highlights = [], recommendations = [], confidence = null, raw_response = "", metadata = null } =
                payload.result || {};
            this._renderList(this.highlights, highlights, "No highlights yet.");
            this._renderList(this.recommendations, recommendations, "No experiments suggested.");
            if (this.confidence) {
                this.confidence.textContent = confidence === null ? "—" : Number(confidence).toFixed(2);
            }
            if (this.rawResponse) {
                this.rawResponse.textContent = raw_response || "";
            }
            if (this.summary) {
                const parts = [];
                if (metadata?.title) {
                    parts.push(`Title: ${metadata.title}`);
                }
                if (metadata?.author) {
                    parts.push(`Creator: ${metadata.author}`);
                }
                if (metadata?.platform) {
                    parts.push(`Platform: ${metadata.platform}`);
                }
                this.summary.textContent = parts.join(" • ");
                this.summary.classList.toggle("d-none", parts.length === 0);
            }
            return payload;
        }

        _renderList(container, items, emptyMessage) {
            if (!container) {
                return;
            }
            container.innerHTML = "";
            if (!items || items.length === 0) {
                const emptyItem = document.createElement("li");
                emptyItem.className = "insight-empty";
                emptyItem.textContent = emptyMessage;
                container.appendChild(emptyItem);
                return;
            }
            items.forEach((item) => {
                const li = document.createElement("li");
                li.textContent = typeof item === "string" ? item : item?.text || "";
                container.appendChild(li);
            });
        }
    }

    class ChatNode extends BoardNode {
        constructor(board, element) {
            super(board, element);
            this.chatWindow = element.querySelector('[data-role="chat-window"]');
            this.placeholder = element.querySelector('[data-role="chat-placeholder"]');
            this.form = element.querySelector('[data-role="chat-form"]');
            this.input = element.querySelector('[data-role="chat-input"]');
            this.submitButton = this.form?.querySelector('button[type="submit"]');
            this.history = [];
            this.context = null;
            if (this.form) {
                this.form.addEventListener("submit", (event) => {
                    event.preventDefault();
                    this._send();
                });
            }
        }

        receive(payload) {
            if (!payload || !payload.result) {
                this._setEnabled(false);
                return false;
            }
            this.context = payload;
            if (this.placeholder) {
                this.placeholder.remove();
                this.placeholder = null;
            }
            const intro = this._buildIntro(payload);
            if (this.chatWindow) {
                this.chatWindow.innerHTML = "";
                if (intro) {
                    this._addMessage("assistant", intro);
                }
            }
            this.history = intro ? [{ role: "assistant", content: intro }] : [];
            this._setEnabled(true);
            return false;
        }

        async _send() {
            if (!this.context || !this.input) {
                return;
            }
            const message = this.input.value.trim();
            if (!message) {
                return;
            }
            this._addMessage("user", message);
            this.history.push({ role: "user", content: message });
            this.input.value = "";
            this._setEnabled(false);
            try {
                const response = await fetch(this.board.endpoints.chat, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-CSRFToken": this.board.csrfToken,
                    },
                    body: JSON.stringify({
                        message,
                        history: this.history,
                        platform: this.context.platform,
                        url: this.context.url,
                        objectives: this.context.objectives,
                        analysis: this.context.result,
                    }),
                });
                const data = await response.json();
                if (!response.ok || !data.ok) {
                    const messageText = data.error || "Gemini could not respond.";
                    this.board.showToast("warning", messageText);
                    this.history.pop();
                    return;
                }
                const reply = data.response || "";
                this._addMessage("assistant", reply);
                this.history.push({ role: "assistant", content: reply });
            } catch (error) {
                console.error("Chat request failed", error);
                this.board.showToast("danger", "Unable to reach Gemini chat.");
                this.history.pop();
            } finally {
                this._setEnabled(true);
            }
        }

        _buildIntro(payload) {
            const result = payload.result || {};
            const metadata = result.metadata || {};
            const highlights = Array.isArray(result.highlights) ? result.highlights.filter(Boolean) : [];
            const recommendations = Array.isArray(result.recommendations)
                ? result.recommendations.filter(Boolean)
                : [];
            const parts = [];

            if (metadata.title && metadata.author) {
                parts.push(`Reviewing "${metadata.title}" by ${metadata.author}.`);
            } else if (metadata.title) {
                parts.push(`Reviewing "${metadata.title}".`);
            } else {
                parts.push("Reviewing this video analysis.");
            }

            if (highlights.length) {
                parts.push(`Top highlight: ${highlights[0]}`);
            }
            if (recommendations.length) {
                parts.push(`Priority experiment: ${recommendations[0]}`);
            }

            parts.push("What should we dig into next?");

            return parts.join(" ");
        }

        _addMessage(role, text) {
            if (!this.chatWindow) {
                return;
            }
            const bubble = document.createElement("div");
            bubble.className = `chat-message chat-message--${role}`;
            bubble.textContent = text;
            this.chatWindow.appendChild(bubble);
            this.chatWindow.scrollTo({ top: this.chatWindow.scrollHeight, behavior: "smooth" });
        }

        _setEnabled(enabled) {
            if (this.input) {
                this.input.disabled = !enabled;
            }
            if (this.submitButton) {
                this.submitButton.disabled = !enabled;
                this.submitButton.textContent = enabled ? "Send" : "Sending…";
            }
        }
    }

    const whiteboard = new Whiteboard(canvas, connectionLayer, connectionsGroup, toastRegion);
    whiteboard.init();
})();
