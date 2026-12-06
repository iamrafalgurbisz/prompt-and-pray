# Sourced by every scripts/* command and by the session-start hook (AGENTS.md CMD-5).
# Agents and CI run non-interactive shells that never read ~/.bashrc, so version managers
# set up there (nvm, fnm, …) are missing and tools such as node or pnpm are not on PATH.
# This puts them back. Starter-managed: project-specific setup belongs in the scripts themselves.

# Version-manager init scripts are not written for `set -eu`; relax it while they load.
_aw_e=; _aw_u=; case $- in *e*) _aw_e=1 ;; esac; case $- in *u*) _aw_u=1 ;; esac
_aw_pf=$(shopt -po pipefail || true)   # exits 1 when pipefail is off
set +eu

_aw_path() { [ -d "$1" ] && case ":$PATH:" in *":$1:"*) ;; *) PATH="$1:$PATH" ;; esac; }

# Node: nvm uses the project's .nvmrc, else nvm's default alias, like a fresh terminal does,
# whatever node the parent process happened to have on PATH. Then fnm, volta, pnpm home.
if ! command -v nvm >/dev/null 2>&1 && [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  . "$NVM_DIR/nvm.sh" --no-use
  if [ -f .nvmrc ]; then nvm use --silent >/dev/null 2>&1; else nvm use --silent default >/dev/null 2>&1; fi
fi
command -v fnm >/dev/null 2>&1 && eval "$(fnm env 2>/dev/null)"
_aw_path "$HOME/.volta/bin"
_aw_path "${PNPM_HOME:-$HOME/.local/share/pnpm}"

# Polyglot managers and common user-level bin directories
_aw_path "$HOME/.local/share/mise/shims"
_aw_path "${ASDF_DATA_DIR:-$HOME/.asdf}/shims"
_aw_path "${PYENV_ROOT:-$HOME/.pyenv}/shims"
_aw_path "$HOME/.cargo/bin"
_aw_path "$HOME/.local/bin"

export PATH
unset -f _aw_path
eval "$_aw_pf"; [ -n "$_aw_e" ] && set -e; [ -n "$_aw_u" ] && set -u
unset _aw_e _aw_u _aw_pf
