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
