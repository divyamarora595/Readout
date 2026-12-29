#!/usr/bin/env python3
"""Record one real command, run in a real zsh on a real pty, as asciicast v2.

usage: record.py OUT.cast "command"

The shell emits OSC 133 markers from its own prompt hooks, so the exit code in
the recording is the one the shell saw. HOME is an empty temp folder, so caches
start cold and no personal config ends up in the recording.
"""
import codecs, fcntl, json, os, pty, re, select, struct, sys, tempfile, termios, time

COLS, ROWS, LIMIT = 80, 24, 100
RC = r"""
unsetopt prompt_sp prompt_cr
PROMPT=$'%{\e]133;A\a%}$ %{\e]133;B\a%}'
preexec() { ran=1; print -n '\e]133;C\a' }
precmd() { local code=$?; [[ -n $ran ]] && print -n "\e]133;D;$code\a"; ran= }
"""

out, command = sys.argv[1:3]
home = tempfile.mkdtemp()
with open(os.path.join(home, ".zshrc"), "w") as f:
    f.write(RC)
env = {k: os.environ[k] for k in ("PATH", "PIP_DISABLE_PIP_VERSION_CHECK") if k in os.environ}
env.update(HOME=home, ZDOTDIR=home, TERM="xterm-256color", LANG="en_US.UTF-8", SHELL="/bin/zsh")

pid, fd = pty.fork()
if pid == 0:
    fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLS, 0, 0))
    os.execve("/bin/zsh", ["zsh", "-i"], env)

decode = codecs.getincrementaldecoder("utf-8")("replace").decode
events, text, sent, start = [], "", False, time.time()
while time.time() - start < LIMIT:
    if not select.select([fd], [], [], 1)[0]:
        continue
    try:
        raw = os.read(fd, 65536)
    except OSError:
        break
    data = decode(raw)
    events.append([round(time.time() - start, 6), "o", data])
    text += data
    if not sent and "\x1b]133;B" in text:
        os.write(fd, command.encode() + b"\r")
        sent = True
    if re.search(r"\x1b\]133;D;\d+\x07.*\x1b\]133;B", text, re.S):
        break
os.close(fd)

done = re.search(r"\x1b\]133;D;(\d+)", text)
if not done:
    sys.exit("no exit code seen, nothing saved")
with open(out, "w") as f:
    head = {"version": 2, "width": COLS, "height": ROWS, "timestamp": int(start), "command": command}
    f.write(json.dumps(head) + "\n")
    f.writelines(json.dumps(e, ensure_ascii=False) + "\n" for e in events)
print(f"{out}: {len(events)} chunks, {events[-1][0]:.1f}s, exit {done[1]}")
