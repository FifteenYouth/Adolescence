-- Forward key edges when the embedded video owns keyboard focus.
local function bind(key, name)
    mp.add_forced_key_binding(key, name, function(event)
        if event.event == "repeat" then return end
        local phase = event.canceled and "cancel" or event.event
        if phase == "press" then
            mp.commandv("script-message", "player-arrow", name, "down")
            phase = "up"
        end
        mp.commandv("script-message", "player-arrow", name, phase)
    end, {complex = true})
end
bind("LEFT", "ArrowLeft")
bind("RIGHT", "ArrowRight")

-- The window receiving key-up may differ from the one that received key-down.
-- Only check the active shortcut while a temporary boost is in progress.
local ok, user32 = pcall(function()
    local ffi = require("ffi")
    ffi.cdef("short __stdcall GetAsyncKeyState(int vKey);")
    return ffi.load("user32")
end)

if ok then
    local codes = { ArrowLeft = 0x25, ArrowRight = 0x27 }
    local watch
    mp.register_script_message("watch-arrow", function(name)
        if watch then
            watch:kill()
            watch = nil
        end
        local code = codes[name]
        if not code then return end
        watch = mp.add_periodic_timer(0.04, function()
            if user32.GetAsyncKeyState(code) < 0 then return end
            watch:kill()
            watch = nil
            mp.commandv("script-message", "player-arrow", name, "released")
        end)
    end)
end
