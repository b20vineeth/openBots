import os
from typing import List

@dataclass
class Greeter:
    def greet(self, name):
        return f"hello {name}"

@cache
def main():
    print(Greeter().greet("world"))
