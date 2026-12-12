"""Produce a Ramsey certificate using integer bit masks, independently of the checker."""
import sys


def generate():
    # The perimeter of a pentagon is color 1, its diagonals color 0.
    lower = "".join("1" if j - i in (1, 4) else "0" for i in range(5) for j in range(i + 1, 5))
    edges = [(i, j) for i in range(6) for j in range(i + 1, 6)]
    bits = {edge: 1 << (14 - index) for index, edge in enumerate(edges)}
    masks = [bits[i, j] | bits[j, k] | bits[i, k]
             for i in range(6) for j in range(i + 1, 6) for k in range(j + 1, 6)]
    witnesses = []
    for graph in range(1 << 15):
        witness = next(i for i, mask in enumerate(masks) if (graph & mask) in (0, mask))
        witnesses.append(chr(65 + witness))
    table = "".join(witnesses)
    return (lower + "\n" + "".join(table[i:i + 128] + "\n"
                                  for i in range(0, len(table), 128))).encode("ascii")


if __name__ == "__main__":
    sys.stdout.buffer.write(generate())
