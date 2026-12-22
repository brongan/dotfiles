# ------------------------------------------------------------------------------
# XDG Base Directories
# ------------------------------------------------------------------------------
# Systemd user services read environment.d instead of .zshenv, while SSH and TTY
# logins do not inherit the systemd user environment.
set -a
source "${HOME}/.config/environment.d/xdg.conf"
if [[ -n "$XDG_RUNTIME_DIR" && -f "${HOME}/.config/environment.d/yubikey-agent.conf" ]]; then
    source "${HOME}/.config/environment.d/yubikey-agent.conf"
fi
set +a

# ------------------------------------------------------------------------------
# ZSH Core Vars
# ------------------------------------------------------------------------------
export ZDOTDIR="${XDG_CONFIG_HOME}/zsh"
export HISTFILE="${XDG_STATE_HOME}/zsh/history"

# Only set XAUTHORITY if Runtime Dir exists to avoid breaking fallback behavior
[[ -n "$XDG_RUNTIME_DIR" ]] && export XAUTHORITY="${XDG_RUNTIME_DIR}/Xauthority"

# ------------------------------------------------------------------------------
# Wayland & Graphics
# ------------------------------------------------------------------------------
if [[ ${XDG_SESSION_TYPE} == wayland ]]; then
    export QT_QPA_PLATFORM=wayland
    export SDL_VIDEODRIVER=wayland
    export MOZ_ENABLE_WAYLAND=1
    export MOZ_WEBRENDER=1
    export MOZ_DBUS_REMOTE=1
    export QT_WAYLAND_FORCE_DPI=physical
    export MOZ_DISABLE_RDD_SANDBOX=1
    export EGL_PLATFORM=wayland
fi
export QT_QPA_PLATFORMTHEME=qt5ct

# ------------------------------------------------------------------------------
# Path Construction
# ------------------------------------------------------------------------------
typeset -U path

# Prepend paths (User specific > System specific)
# Note: systemd-path call removed for speed. Hardcoding is preferred in zshenv.
path=(
    "${HOME}/.local/bin"
    "${CARGO_HOME}/bin"
    "${GOPATH}/bin"
    "${GEM_HOME}/bin"
    "${XDG_STATE_HOME}/nix/profile/bin"
    $path
)

# Optional paths
[[ -d "/usr/lib/cargo/bin" ]] && path+=("/usr/lib/cargo/bin")
[[ -d "/opt/dart-sdk/bin" ]] && path+=("/opt/dart-sdk/bin")

[[ $USERNAME == "brennantracy" && -f "${ZDOTDIR}/google.zshenv" ]] && source "${ZDOTDIR}/google.zshenv"
