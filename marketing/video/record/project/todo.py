"""A tiny todo list."""


class TodoList:
    def __init__(self):
        self.items = []

    def add(self, title):
        """Add a todo, and return its number, counted from 1."""
        self.items.append({"title": title, "done": False})
        return len(self.items)

    def complete(self, number):
        self.items[number]["done"] = True

    def pending(self):
        return [item["title"] for item in self.items if not item["done"]]
