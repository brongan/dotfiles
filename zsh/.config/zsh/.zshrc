# ------------------------------------------------------------------------------
# 1. Interactive Options & Bindings
# ------------------------------------------------------------------------------
# FZF Config (Static variables only)
export FZF_DEFAULT_OPTS="--no-mouse --height 50% -1 --reverse --multi --inline-info"
export FD_OPTIONS="--follow --exclude .git --exclude node_modules"
export FZF_DEFAULT_COMMAND="git ls-files --cached --others --exclude-standard | fd --type f --type l $FD_OPTIONS"
export FZF_CTRL_T_COMMAND="fd --type d $FD_OPTIONS"
export FZF_CTRL_T_OPTS="--preview '([[ -d {} ]] && tree -aC {}) || ([[ -f {} ]] && bat --color=always --style=header,grid --line-range :300 {})'"
export FZF_ALT_C_COMMAND="fd --type f --hidden $FD_OPTIONS"

# ZSH
export TIMEFMT=$'\n================\nCPU\t%P\nuser\t%*U\nsystem\t%*S\ntotal\t%*E'
HISTSIZE=10000
SAVEHIST=10000
setopt APPEND_HISTORY       # Append instead of overwriting
setopt INC_APPEND_HISTORY   # Write to the file immediately after command execution
setopt SHARE_HISTORY        # Share history across multiple open Kitty windows
setopt HIST_IGNORE_ALL_DUPS # Delete old duplicate commands from history
setopt HIST_IGNORE_SPACE    # Don't record commands starting with a space

# Editor Config
export EDITOR="nvim"
export SUDO_EDITOR="nvim"
export SYSTEMD_EDITOR="nvim"
export VISUAL="nvim"

# Pager Config
export LESS="-R"
export LESSOPEN="| bat %s"
export GIT_PAGER="delta"
export MANPAGER="nvim +Man!"
export MANROFFOPT="-c"

# Keybindings (VI Mode)
bindkey -v
bindkey '^A' beginning-of-line
bindkey '^E' end-of-line

# ------------------------------------------------------------------------------
# 2. Integration & Compatibility
# ------------------------------------------------------------------------------
# Fix Java tiling (Moved from wmctrl logic to environment check)
if [[ "$XDG_SESSION_TYPE" == "wayland" ]]; then
    export _JAVA_AWT_WM_NONREPARENTING=1
fi

# Flutter / Chrome
if (($+commands[flutter])); then
    if (($+commands[google - chrome - stable])); then
        export CHROME_EXECUTABLE="google-chrome-stable"
    elif (($+commands[chromium])); then
        export CHROME_EXECUTABLE="chromium"
    fi
fi

# Terminal title
autoload -Uz add-zsh-hook
_title_prefix=${SSH_CONNECTION:+"${(%):-%m}: "}
# Reset to cwd at each prompt, also replacing titles left by nvim, ssh, etc.
_title_precmd() {
    print -rn -- $'\e]2;'"${_title_prefix}${(%):-%~}"$'\a'
}
# Show the running command so busy tabs are identifiable.
_title_preexec() {
    local cmd=${(V)1}
    (( ${#cmd} > 40 )) && cmd="${cmd[1,40]}…"
    print -rn -- $'\e]2;'"${_title_prefix}${cmd}"$'\a'
}
add-zsh-hook precmd _title_precmd
add-zsh-hook preexec _title_preexec

# ------------------------------------------------------------------------------
# 3. Aliases
# ------------------------------------------------------------------------------
# XDG Cleanups
bazel() { /usr/bin/env -u _JAVA_OPTIONS CC=clang bear -- /usr/bin/env bazel --bazelrc=${XDG_CONFIG_HOME}/bazel/bazelrc ${${=_JAVA_OPTIONS}/#/--host_jvm_args=} "$@"; }
alias agy="agy --gemini_dir=${XDG_DATA_HOME:-${HOME}/.local/share}/agy"
alias gpg="gpg --homedir ${XDG_DATA_HOME}/gnupg"
alias irssi="irssi --config=${XDG_CONFIG_HOME}/irssi/config --home=${XDG_DATA_HOME}/irssi"
alias svn="svn --config-dir ${XDG_CONFIG_HOME}/subversion"
alias wget="wget --hsts-file=$XDG_CACHE_HOME/wget-hsts"
alias yarn="yarn --use-yarnrc ${XDG_CONFIG_HOME}/yarn/config"

# General
alias ip="ip -c"
alias rm="rm -i"
alias grep="grep --color=auto"
alias diff="delta"
alias watch=viddy
alias sudoedit="sudo -e"

# Modern Replacements
(($+commands[btop])) && alias top="btop"
if (($+commands[eza])); then
    alias ls='eza --icons=auto'
    alias la='eza --icons=auto -a'
    alias ll='eza --icons=auto -aaglh'
fi

if (($+commands[bat])); then
    alias cat="bat"
elif (($+commands[batcat])); then
    alias cat='/usr/bin/batcat'
    alias bat='/usr/bin/batcat'
fi

alias vim="nvim"
alias pass="passage"

if (($+commands[kitty])); then
    alias s="kitten ssh"
    alias icat="kitty +kitten icat"
fi

if [[ -n $GHOSTTY_RESOURCES_DIR ]]; then
    source "$GHOSTTY_RESOURCES_DIR/shell-integration/zsh/ghostty-integration"
fi

# Btrfs
alias bdf="sudo btrfs filesystem usage"
alias bdu="sudo btrfs filesystem du"

# ------------------------------------------------------------------------------
# 4. Functions
# ------------------------------------------------------------------------------
function xdg-query() {
    xdg-mime query default $(xdg-mime query filetype ${1})
}

# Custom Atuin FZF behavior
atuin-fzf() {
    local selected
    setopt localoptions noglobsubst noposixbuiltins pipefail no_aliases 2>/dev/null
    selected=($(atuin history list --human | fzf --tac))
    local ret=$?
    if [ -n "$selected" ]; then
        RBUFFER="${selected[3,-2]}${RBUFFER}"
    fi
    zle end-of-line
    zle reset-prompt
    return $ret
}

# Jump to open T3 Code repos and worktrees
rj() {
    local dir
    dir=$(t3-repo-jump "$@") || return
    [[ -n "$dir" ]] || return 0
    builtin cd -- "$dir"
}

_rj_widget() {
    local dir
    dir=$(t3-repo-jump </dev/tty)
    [[ -n "$dir" ]] || { zle redisplay; return 0; }
    zle push-line
    BUFFER=" builtin cd -- ${(q)dir}"
    zle accept-line
}

# ------------------------------------------------------------------------------
# 5. Completions
# ------------------------------------------------------------------------------
# Run `zellij setup --generate-completion zsh > $ZDOTDIR/completions/_zellij` manually once
# Run `jj util completion zsh > $ZDOTDIR/completions/_jj` manually once
fpath=(${ZDOTDIR}/completions $fpath)

if (($+commands[nix])); then
    fpath=(/usr/share/zsh/site-functions/ $fpath)
fi

setopt EXTENDED_GLOB
autoload -Uz compinit
if [[ -n ${ZDOTDIR}/.zcompdump(#qN.mh+24) ]]; then
    compinit -d "${ZDOTDIR}/.zcompdump"
else
    compinit -i -d "${ZDOTDIR}/.zcompdump"
    touch "${ZDOTDIR}/.zcompdump"
fi
unsetopt EXTENDED_GLOB

if (($+commands[eza])); then
    compdef eza=ls
fi

for fzf_base in \
    /usr/share/fzf \
    /usr/share/doc/fzf/examples \
    ~/.fzf \
    ~/.local/state/nix/profile/share/fzf \
    /run/current-system/sw/share/fzf; do
    if [[ -f "${fzf_base}/key-bindings.zsh" ]]; then
        source "${fzf_base}/key-bindings.zsh"
        source "${fzf_base}/completion.zsh"
        break
    fi
done

if [[ -d /usr/share/zsh/plugins ]]; then
    source /usr/share/zsh/plugins/zsh-autosuggestions/zsh-autosuggestions.zsh
    source /usr/share/zsh/plugins/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh
elif [[ -d /usr/share/zsh-syntax-highlighting ]]; then
    source /usr/share/zsh-autosuggestions/zsh-autosuggestions.zsh
    source /usr/share/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh
fi
# ------------------------------------------------------------------------------
# 6. Tool Initialization
# ------------------------------------------------------------------------------

# Atuin
if (($+commands[atuin])); then
    export ATUIN_NOBIND=1
    eval "$(atuin init zsh)"
    zle -N atuin-fzf
    bindkey '^R' atuin-fzf
fi

# Repo jump
if (($+commands[t3-repo-jump])); then
    zle -N _rj_widget
    bindkey -M viins '^G' _rj_widget
    bindkey -M vicmd '^G' _rj_widget
fi

# Google
if [[ $USERNAME == "brennantracy" && -f "${ZDOTDIR}/google.zsh" ]]; then
    source "${ZDOTDIR}/google.zsh"
fi

# Direnv
(($+commands[direnv])) && eval "$(direnv hook zsh)"

# Zoxide (Replaces cd)
if (($+commands[zoxide])); then
    alias cd=z
    eval "$(zoxide init zsh)"
fi

(($+commands[starship])) && eval "$(starship init zsh)"

if [[ -n "$KITTY_INSTALLATION_DIR" ]]; then
    export KITTY_SHELL_INTEGRATION="enabled"
    autoload -Uz -- "$KITTY_INSTALLATION_DIR"/shell-integration/zsh/kitty-integration
    kitty-integration
    unfunction kitty-integration
fi
