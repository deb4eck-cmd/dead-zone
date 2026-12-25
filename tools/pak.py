"""Tiny container format shared by all game assets.
[u32 magic 'DZPK'][u32 header bytes][json header][blobs, 4-byte aligned]
header = {"files": {name: [offset, length]}, ...extra metadata}"""
import json, struct

def write_pak(path, files, **meta):
    off, table, body = 0, {}, []
    for name, blob in files.items():
        blob = bytes(blob); table[name] = [off, len(blob)]
        pad = -len(blob) % 4
        body.append(blob + b'\0' * pad); off += len(blob) + pad
    head = json.dumps({"files": table, **meta}, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<II', 0x4B505A44, len(head))); f.write(head); f.writelines(body)
    print(f'{path}: {len(files)} files, {(off + len(head)) / 2**20:.2f} MB')
