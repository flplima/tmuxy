import unittest

from todo import TodoList


class TestTodoList(unittest.TestCase):
    def test_complete_marks_the_todo_by_its_number(self):
        todos = TodoList()
        todos.add("buy milk")
        walk = todos.add("walk the dog")
        todos.add("call mom")
        todos.complete(walk)
        self.assertEqual(todos.pending(), ["buy milk", "call mom"])


if __name__ == "__main__":
    unittest.main()
