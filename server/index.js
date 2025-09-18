const express = require("express");
const path = require("path");
const WebSocket = require("ws");
const app = express();
const port = 3000;

// This object will store the full, persistent state of the printer.
let printerState = {
    // We'll initialize with default values.
    temperatures: {
        tool0: {
            actual: null,
            target: null,
        },
        heater_bed: {
            actual: null,
            target: null,
        }
    },
    print_stats: {
        state: "standby",
        filament_used: 0,
        print_duration: 0,
        filename: "No file printing.",
    },
    // LED state
    lightSw: 0,
    // Flat properties for frontend compatibility
    printState: "standby",
    printFileName: "No file printing.",
    printProgress: 0,
    printJobTime: 0,
    nozzleTemp: null,
    bedTemp0: null
};

const wss = new WebSocket.Server({ noServer: true });

// This function now sends the entire, combined printerState object.
const broadcast = () => {
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(printerState));
        }
    });
};

app.use(express.json());
app.use(express.static(path.join(__dirname, "")));

app.post("/webhook", (req, res) => {
    console.log("Received webhook data:", req.body);
    
    // Merge the new data with the existing printerState.
    // This is the key change.
    Object.assign(printerState, req.body);
    
    // Ensure nested structures are properly updated
    if (req.body.temperatures) {
        if (req.body.temperatures.tool0) {
            printerState.nozzleTemp = req.body.temperatures.tool0.actual;
        }
        if (req.body.temperatures.heater_bed) {
            printerState.bedTemp0 = req.body.temperatures.heater_bed.actual;
        }
    }
    
    if (req.body.print_stats) {
        printerState.printState = req.body.print_stats.state;
        printerState.printFileName = req.body.print_stats.filename;
        printerState.printJobTime = req.body.print_stats.print_duration;
    }
    
    // Now broadcast the complete state, not just the new data.
    broadcast();
    
    res.status(200).send("Webhook received successfully!");
});

// Command endpoint for HTTP requests
app.post("/command", (req, res) => {
    console.log("Received command:", req.body);
    
    const { method, params } = req.body;
    
    if (method === "set") {
        // Handle pause command
        if (params.pause !== undefined) {
            if (params.pause === 1) {
                printerState.print_stats.state = "paused";
                printerState.printState = "paused";
            } else if (params.pause === 0) {
                printerState.print_stats.state = "printing";
                printerState.printState = "printing";
            }
        }
        // Handle stop command
        else if (params.stop !== undefined && params.stop === 1) {
            printerState.print_stats.state = "standby";
            printerState.printState = "standby";
            printerState.print_stats.filename = "No file printing.";
            printerState.printFileName = "No file printing.";
            printerState.printProgress = 0;
            printerState.printJobTime = 0;
        }
        // Handle LED command
        else if (params.lightSw !== undefined) {
            printerState.lightSw = params.lightSw;
        }
        
        // Broadcast the updated state
        broadcast();
        res.status(200).json({ status: "success", updatedState: printerState });
    } else {
        res.status(400).json({ error: "Unknown method" });
    }
});

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
});

const server = app.listen(port, () => {
    console.log(`Klipper webhook server listening at http://localhost:${port}`);
});

server.on("upgrade", (request, socket, head) => {
    wss.handleUpgrade(request, socket, head, ws => {
        wss.emit("connection", ws, request);
    });
});

// WebSocket connection handling
wss.on("connection", (ws) => {
    console.log("New WebSocket client connected");
    
    // Send current state to newly connected client
    ws.send(JSON.stringify(printerState));
    
    ws.on("message", (message) => {
        try {
            const data = JSON.parse(message);
            console.log("Received WebSocket message:", data);
            
            // Handle commands from the frontend
            if (data.method === "set") {
                // Handle pause command
                if (data.params.pause !== undefined) {
                    if (data.params.pause === 1) {
                        printerState.print_stats.state = "paused";
                        printerState.printState = "paused";
                    } else if (data.params.pause === 0) {
                        printerState.print_stats.state = "printing";
                        printerState.printState = "printing";
                    }
                }
                // Handle stop command
                else if (data.params.stop !== undefined && data.params.stop === 1) {
                    printerState.print_stats.state = "standby";
                    printerState.printState = "standby";
                    printerState.print_stats.filename = "No file printing.";
                    printerState.printFileName = "No file printing.";
                    printerState.printProgress = 0;
                    printerState.printJobTime = 0;
                }
                // Handle LED command
                else if (data.params.lightSw !== undefined) {
                    printerState.lightSw = data.params.lightSw;
                }
                
                // Broadcast the updated state to all clients
                broadcast();
            }
        } catch (error) {
            console.error("Error processing WebSocket message:", error);
        }
    });
    
    ws.on("close", () => {
        console.log("WebSocket client disconnected");
    });
});
