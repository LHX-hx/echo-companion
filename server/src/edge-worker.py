#!/usr/bin/env python3
"""Edge TTS 常驻工作进程。

为什么存在：tts.js 每次合成 spawn `python -m edge_tts` 都要付
~1.5s 的解释器启动 + 模块导入开销，语音对话里每句话都等不起。
这个进程只启动一次、常驻收活，单次合成只剩「连微软 + 合成」的
网络时间（约 0.5~1.2s）。

协议（JSON 行，一行一个任务）：
  stdin  ← {"id": 1, "voice": "en-US-EmmaNeural", "text": "...", "rate": "+0%", "pitch": "+0Hz"}
  stdout → {"id": 1, "ok": true, "b64": "<mp3 base64>"}
        或 {"id": 1, "ok": false, "err": "..."}

注意：stdin 用线程池里的阻塞 read 读——Windows Proactor 的管道
transport 在 3.14 有 EOF 崩溃的毛病，绕开它。
stdin 关闭（父进程退出）时进程自动跟着退。
"""

import asyncio
import base64
import json
import sys

from edge_tts import Communicate

SYNTH_TIMEOUT = 12  # 单次合成的超时（秒），超了回 err，别挂死整个进程

_stdout_lock = asyncio.Lock()


def reply(obj: dict) -> None:
    """把应答作为一行 JSON 写回 stdout。行级原子性靠锁，防并发交错。"""
    line = json.dumps(obj, ensure_ascii=False)

    async def _write() -> None:
        async with _stdout_lock:
            sys.stdout.write(line + "\n")
            sys.stdout.flush()

    try:
        asyncio.get_running_loop().create_task(_write())
    except RuntimeError:
        pass


async def synth(task: dict) -> dict:
    try:
        com = Communicate(
            task["text"],
            task["voice"],
            rate=task.get("rate") or "+0%",
            pitch=task.get("pitch") or "+0Hz",
        )
        chunks = bytearray()
        async for piece in com.stream():
            if piece["type"] == "audio":
                chunks.extend(piece["data"])
        # 太短多半是异常占位；正常一句话至少几 KB
        if len(chunks) < 800:
            raise RuntimeError(f"audio too small: {len(chunks)} bytes")
        return {
            "id": task["id"],
            "ok": True,
            "b64": base64.b64encode(bytes(chunks)).decode("ascii"),
        }
    except Exception as e:  # 单任务失败不能带走进程
        return {"id": task["id"], "ok": False, "err": str(e)[:300]}


async def guarded(task: dict) -> None:
    """合成 + 回包。wait_for 的超时异常必须有人接，否则一直告警 unretrieved。"""
    try:
        result = await asyncio.wait_for(synth(task), SYNTH_TIMEOUT)
    except asyncio.TimeoutError:
        result = {"id": task["id"], "ok": False, "err": "timeout"}
    reply(result)


async def main() -> None:
    loop = asyncio.get_running_loop()
    pending: set = set()

    def on_line(raw: bytes) -> None:
        line = raw.strip()
        if not line:
            return
        try:
            task = json.loads(line)
            task["id"] = int(task["id"])
        except Exception:
            return
        t = asyncio.ensure_future(guarded(task))
        pending.add(t)
        t.add_done_callback(pending.discard)

    # 阻塞 readline 放线程池：跨平台、不碰 Proactor 管道
    while True:
        raw = await loop.run_in_executor(None, sys.stdin.buffer.readline)
        if not raw:  # stdin 关闭：父进程走了
            break
        on_line(raw)

    if pending:  # 把手上还跑着的任务收完尾再退（最多等 6 秒）
        await asyncio.wait(pending, timeout=6)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
