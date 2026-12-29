"""Raw 16-bit audio as a WAV file."""

import struct


def pcm16_to_wav(pcm: bytes, rate: int, channels: int = 1) -> bytes:
    header = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVE"
    header += b"fmt " + struct.pack("<IHHIIHH", 16, 1, channels, rate, rate * channels * 2, channels * 2, 16)
    header += b"data" + struct.pack("<I", len(pcm))
    return header + pcm
