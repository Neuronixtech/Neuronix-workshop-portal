// Seed content for the 17-day Neuronix workshop.
// Edit freely, or manage quizzes and coding challenges from the Admin > Content page.
// This file is only used to fill an EMPTY database the first time the server starts.

const milestones = [
  { id: 6, day: 6, title: 'Python mini project', max: 50, brief: 'Build a Python data-cleaning and report tool and share the GitHub link.' },
  { id: 11, day: 11, title: 'Full-stack web app', max: 100, brief: 'Build a full-stack web app with login, database and REST API, and share the live link and GitHub link.' },
  { id: 17, day: 17, title: 'AI-powered capstone', max: 100, brief: 'Add a working machine learning model to your web app, and share the live link, GitHub link and a short demo note.' },
];

const days = [
  { day: 1, track: 'Python', title: 'Python setup, syntax and data types',
    summary: 'Run your first program. Learn variables, numbers, strings and input/output.',
    lesson: `<h3>What you will learn</h3><ul><li>Running Python and writing your first program</li><li>Variables and data types: int, float, str, bool</li><li>Operators and string formatting</li></ul>
<h3>Try it</h3><pre><code>name = "Asha"
age = 20
print(f"{name} is {age} years old")
print(7 // 2, 7 % 2, 2 ** 5)</code></pre>
<p>Use <b>type(x)</b> to see the type of a value. Python decides the type from the value you store.</p>` },
  { day: 2, track: 'Python', title: 'Conditions, loops and logic building',
    summary: 'Make decisions with if/elif/else and repeat work with for and while loops.',
    lesson: `<h3>What you will learn</h3><ul><li>if / elif / else and comparison operators</li><li>for loops with range(), while loops</li><li>break and continue</li></ul>
<pre><code>for i in range(1, 6):
    if i % 2 == 0:
        print(i, "is even")
    else:
        print(i, "is odd")</code></pre>
<p>Tip: write the steps in plain words first, then turn each step into code.</p>` },
  { day: 3, track: 'Python', title: 'Functions, lists, dictionaries and sets',
    summary: 'Package code into functions and store data in lists, dicts, tuples and sets.',
    lesson: `<h3>What you will learn</h3><ul><li>Defining functions with def, parameters and return values</li><li>Lists, tuples, dictionaries and sets</li><li>List comprehensions</li></ul>
<pre><code>def square_all(nums):
    return [n * n for n in nums]

marks = {"asha": 82, "ravi": 74}
print(square_all([1, 2, 3]), marks["asha"])</code></pre>` },
  { day: 4, track: 'Python', title: 'OOP, file handling and exceptions',
    summary: 'Model real things with classes, read and write files, and handle errors safely.',
    lesson: `<h3>What you will learn</h3><ul><li>Classes, objects, __init__ and self</li><li>Reading and writing text files with open()</li><li>try / except / finally</li></ul>
<pre><code>class Student:
    def __init__(self, name):
        self.name = name

    def greet(self):
        return "Hi, " + self.name

try:
    print(10 / 0)
except ZeroDivisionError:
    print("Cannot divide by zero")</code></pre>` },
  { day: 5, track: 'Python', title: 'NumPy, Pandas and Git and GitHub',
    summary: 'Work with arrays and tables, and save your work with Git.',
    lesson: `<h3>What you will learn</h3><ul><li>NumPy arrays and fast maths</li><li>Pandas Series and DataFrames</li><li>Git basics: init, add, commit, push</li></ul>
<pre><code>git init
git add .
git commit -m "First commit"
git branch -M main
git remote add origin &lt;your-repo-url&gt;
git push -u origin main</code></pre>
<p>Create a free GitHub account today. You will push every project there.</p>` },
  { day: 6, track: 'Python', title: 'Project day: Python data-cleaning tool',
    summary: 'Build and present your first mini project. Submit it on the Projects page.',
    lesson: `<h3>Project brief</h3><p>Build a Python tool that reads a messy CSV file, cleans it and prints a short report.</p>
<ul><li>Strip spaces and fix the case of names</li><li>Remove empty rows and duplicates</li><li>Print the number of rows before and after cleaning</li><li>Save the cleaned data to a new CSV file</li></ul>
<p>Push your code to GitHub with a README, then submit the link on the <b>Projects</b> page.</p>` },
  { day: 7, track: 'Full Stack', title: 'HTML5, CSS3 and responsive layouts',
    summary: 'Build the structure and style of a web page that works on every screen.',
    lesson: `<h3>What you will learn</h3><ul><li>Semantic HTML: header, nav, main, section, footer</li><li>CSS selectors, the box model, colours and fonts</li><li>Flexbox, grid and media queries</li></ul>
<pre><code>.cards { display: flex; gap: 16px; flex-wrap: wrap; }
@media (max-width: 600px) {
  .cards { flex-direction: column; }
}</code></pre>` },
  { day: 8, track: 'Full Stack', title: 'JavaScript ES6, DOM and fetch API',
    summary: 'Add behaviour to pages with JavaScript and call APIs with fetch.',
    lesson: `<h3>What you will learn</h3><ul><li>let, const, arrow functions, template strings</li><li>Arrays: map, filter, reduce</li><li>Selecting elements, events and the fetch API</li></ul>
<pre><code>const nums = [1, 2, 3, 4];
const evens = nums.filter(n => n % 2 === 0);
console.log(evens.map(n => n * 10));</code></pre>` },
  { day: 9, track: 'Full Stack', title: 'Node.js, Express and REST APIs',
    summary: 'Create a server that answers requests and returns JSON.',
    lesson: `<h3>What you will learn</h3><ul><li>Node.js and npm</li><li>Express routes and middleware</li><li>REST: GET, POST, PUT, DELETE and status codes</li></ul>
<pre><code>const express = require("express");
const app = express();
app.get("/api/hello", (req, res) =&gt; res.json({ msg: "Hello" }));
app.listen(3000);</code></pre>` },
  { day: 10, track: 'Full Stack', title: 'Databases, login and authentication',
    summary: 'Store data with SQL or MongoDB and protect your app with login.',
    lesson: `<h3>What you will learn</h3><ul><li>Tables, rows, SELECT / INSERT / UPDATE / DELETE</li><li>Password hashing and sessions or tokens</li><li>Never store plain passwords or secrets in code</li></ul>
<pre><code>SELECT name, marks FROM students WHERE marks &gt; 60 ORDER BY marks DESC;</code></pre>` },
  { day: 11, track: 'Full Stack', title: 'Project day: full-stack web app',
    summary: 'Build, deploy and present a full-stack app. Submit it on the Projects page.',
    lesson: `<h3>Project brief</h3><p>Build a small full-stack app, for example a student notes app or a to-do tracker.</p>
<ul><li>A responsive front end</li><li>An Express REST API</li><li>A database with create, read, update and delete</li><li>User login</li></ul>
<p>Deploy it, push the code to GitHub, and submit both links on the <b>Projects</b> page.</p>` },
  { day: 12, track: 'AI / ML', title: 'AI foundations, ML workflow and data preparation',
    summary: 'Understand how machines learn and prepare data for a model.',
    lesson: `<h3>What you will learn</h3><ul><li>AI vs machine learning vs deep learning</li><li>Features, labels, training and testing</li><li>Cleaning data, handling missing values and scaling</li></ul>
<p>The ML workflow: collect data, clean it, split it, train a model, evaluate it, then use it.</p>` },
  { day: 13, track: 'AI / ML', title: 'Regression and classification with scikit-learn',
    summary: 'Train your first models to predict numbers and categories.',
    lesson: `<h3>What you will learn</h3><ul><li>Linear regression for predicting numbers</li><li>Classification, for example spam or not spam</li><li>fit() and predict() in scikit-learn</li></ul>
<pre><code>from sklearn.linear_model import LinearRegression
model = LinearRegression().fit(X_train, y_train)
print(model.predict(X_test))</code></pre>` },
  { day: 14, track: 'AI / ML', title: 'Model evaluation, clustering and features',
    summary: 'Measure how good a model is and find groups in unlabelled data.',
    lesson: `<h3>What you will learn</h3><ul><li>Accuracy, precision, recall and the confusion matrix</li><li>Overfitting and underfitting</li><li>K-Means clustering</li></ul>
<p>Accuracy alone can mislead when one class is much rarer than the other. Always check precision and recall too.</p>` },
  { day: 15, track: 'AI / ML', title: 'Neural networks with TensorFlow and Keras',
    summary: 'Meet neurons, layers and activation functions, and train a small network.',
    lesson: `<h3>What you will learn</h3><ul><li>Neurons, layers, weights and activation functions</li><li>Epochs, batches and loss</li><li>Building a model with Keras</li></ul>
<pre><code>model = keras.Sequential([
  keras.layers.Dense(16, activation="relu"),
  keras.layers.Dense(1, activation="sigmoid"),
])</code></pre>` },
  { day: 16, track: 'AI / ML', title: 'Serve your model as an API and connect it',
    summary: 'Save a trained model and let your web app ask it for predictions.',
    lesson: `<h3>What you will learn</h3><ul><li>Saving and loading a trained model</li><li>A FastAPI or Flask endpoint that returns predictions as JSON</li><li>Calling that endpoint from your Day 11 app</li></ul>
<pre><code>@app.post("/predict")
def predict(data: Features):
    return {"prediction": model.predict([data.values])[0]}</code></pre>` },
  { day: 17, track: 'AI / ML', title: 'Capstone and demo day',
    summary: 'Present your AI-powered web app and submit your capstone.',
    lesson: `<h3>Capstone brief</h3><p>Show your Day 11 web app with a working machine learning model inside it.</p>
<ul><li>Start your demo with the problem and who it helps</li><li>Show the app working end to end</li><li>Explain how you trained and evaluated the model</li><li>Mention limits and what you would improve next</li></ul>
<p>Submit the live link, GitHub link and a short demo note on the <b>Projects</b> page.</p>` },
];

// Coding challenges. tests: [expression, expected, optional label]
// Python: expected is a Python literal. JavaScript: expected is JSON.
const challenges = [
  { day: 1, title: 'Greet a student', lang: 'python', marks: 10,
    prompt: 'Write a function greet(name) that returns the text "Hello, NAME!" for the given name.',
    starter: 'def greet(name):\n    # return the greeting\n    pass\n',
    tests: [['greet("Asha")', "'Hello, Asha!'"], ['greet("Ravi")', "'Hello, Ravi!'"]] },
  { day: 1, title: 'Area of a circle', lang: 'python', marks: 10,
    prompt: 'Write a function area_circle(r) that returns the area of a circle, using 3.14159 for pi, rounded to 2 decimal places.',
    starter: 'def area_circle(r):\n    pass\n',
    tests: [['area_circle(1)', '3.14'], ['area_circle(2)', '12.57'], ['area_circle(0)', '0.0']] },
  { day: 2, title: 'Even or odd', lang: 'python', marks: 10,
    prompt: 'Write a function is_even(n) that returns True if n is even and False otherwise.',
    starter: 'def is_even(n):\n    pass\n',
    tests: [['is_even(4)', 'True'], ['is_even(7)', 'False'], ['is_even(0)', 'True']] },
  { day: 2, title: 'FizzBuzz list', lang: 'python', marks: 10,
    prompt: 'Write a function fizzbuzz(n) that returns a list of strings for 1 to n. Use "Fizz" for multiples of 3, "Buzz" for multiples of 5, "FizzBuzz" for both, otherwise the number as text.',
    starter: 'def fizzbuzz(n):\n    pass\n',
    tests: [['fizzbuzz(5)', "['1', '2', 'Fizz', '4', 'Buzz']"], ['fizzbuzz(15)[-1]', "'FizzBuzz'"], ['fizzbuzz(3)', "['1', '2', 'Fizz']"]] },
  { day: 3, title: 'Word counter', lang: 'python', marks: 10,
    prompt: 'Write a function word_count(text) that returns a dictionary with the count of each word. Ignore upper or lower case and split on spaces.',
    starter: 'def word_count(text):\n    pass\n',
    tests: [['word_count("a b a")', "{'a': 2, 'b': 1}"], ['word_count("Hi hi HI")', "{'hi': 3}"], ['word_count("")', '{}']] },
  { day: 3, title: 'Unique and sorted', lang: 'python', marks: 10,
    prompt: 'Write a function unique_sorted(nums) that returns a sorted list with duplicates removed.',
    starter: 'def unique_sorted(nums):\n    pass\n',
    tests: [['unique_sorted([3, 1, 3, 2])', '[1, 2, 3]'], ['unique_sorted([])', '[]'], ['unique_sorted([5, 5, 5])', '[5]']] },
  { day: 4, title: 'Safe divide', lang: 'python', marks: 10,
    prompt: 'Write a function safe_divide(a, b) that returns a / b, or None if b is zero. Use try / except.',
    starter: 'def safe_divide(a, b):\n    raise NotImplementedError("write your code here")\n',
    tests: [['safe_divide(10, 2)', '5.0'], ['safe_divide(1, 0)', 'None'], ['safe_divide(9, 3)', '3.0']] },
  { day: 4, title: 'Stack class', lang: 'python', marks: 10,
    prompt: 'Write a class Stack with methods push(item), pop() and size(). pop() removes and returns the last item pushed.',
    starter: 'class Stack:\n    def __init__(self):\n        pass\n\n    def push(self, item):\n        pass\n\n    def pop(self):\n        pass\n\n    def size(self):\n        pass\n',
    tests: [['(lambda s: (s.push(1), s.push(2), s.pop())[-1])(Stack())', '2', 'push 1, push 2, pop gives 2'], ['(lambda s: (s.push("a"), s.push("b"), s.pop(), s.size())[-1])(Stack())', '1', 'size after one pop is 1'], ['Stack().size()', '0', 'new stack has size 0']] },
  { day: 5, title: 'Mean of numbers', lang: 'python', marks: 10,
    prompt: 'Write a function mean(nums) that returns the average of a list of numbers.',
    starter: 'def mean(nums):\n    pass\n',
    tests: [['mean([1, 2, 3, 4])', '2.5'], ['mean([10])', '10.0'], ['mean([2, 4, 6])', '4.0']] },
  { day: 5, title: 'Min-max scaling', lang: 'python', marks: 10,
    prompt: 'Write a function normalize(nums) that scales numbers to the range 0 to 1 using (x - min) / (max - min).',
    starter: 'def normalize(nums):\n    pass\n',
    tests: [['normalize([0, 5, 10])', '[0.0, 0.5, 1.0]'], ['normalize([2, 4])', '[0.0, 1.0]'], ['normalize([10, 20, 30, 40])[1]', '0.3333333333333333']] },
  { day: 6, title: 'Clean names', lang: 'python', marks: 10,
    prompt: 'Write a function clean_names(rows) that takes a list of names, strips spaces, converts each to Title Case, and drops empty names.',
    starter: 'def clean_names(rows):\n    pass\n',
    tests: [['clean_names(["  asha ", "RAVI"])', "['Asha', 'Ravi']"], ['clean_names(["", "  ", "kiran"])', "['Kiran']"], ['clean_names([])', '[]']] },
  { day: 8, title: 'Sum an array', lang: 'javascript', marks: 10,
    prompt: 'Write a function sumArray(arr) that returns the sum of all numbers in the array.',
    starter: 'function sumArray(arr) {\n  // your code\n}\n',
    tests: [['sumArray([1, 2, 3])', '6'], ['sumArray([])', '0'], ['sumArray([10, -4])', '6']] },
  { day: 8, title: 'Capitalize words', lang: 'javascript', marks: 10,
    prompt: 'Write a function capitalize(str) that makes the first letter of every word uppercase and keeps the rest as it is.',
    starter: 'function capitalize(str) {\n  // your code\n}\n',
    tests: [['capitalize("hello world")', '"Hello World"'], ['capitalize("neuronix")', '"Neuronix"'], ['capitalize("")', '""']] },
  { day: 9, title: 'Parse a query string', lang: 'javascript', marks: 10,
    prompt: 'Write a function parseQuery(qs) that turns "a=1&b=2" into the object {a: "1", b: "2"}. An empty string gives an empty object.',
    starter: 'function parseQuery(qs) {\n  // your code\n}\n',
    tests: [['parseQuery("a=1&b=2")', '{"a":"1","b":"2"}'], ['parseQuery("")', '{}'], ['parseQuery("name=asha")', '{"name":"asha"}']] },
  { day: 10, title: 'Strong password check', lang: 'javascript', marks: 10,
    prompt: 'Write a function isStrongPassword(p) that returns true only if p has at least 8 characters, at least one digit and at least one uppercase letter.',
    starter: 'function isStrongPassword(p) {\n  // your code\n}\n',
    tests: [['isStrongPassword("Abcdef12")', 'true'], ['isStrongPassword("abcdefgh")', 'false'], ['isStrongPassword("Ab1")', 'false'], ['isStrongPassword("abcdefg1")', 'false']] },
  { day: 11, title: 'Sort by key', lang: 'javascript', marks: 10,
    prompt: 'Write a function sortBy(items, key) that returns a NEW array of objects sorted from smallest to largest by the given key. Do not change the original array.',
    starter: 'function sortBy(items, key) {\n  // your code\n}\n',
    tests: [['sortBy([{a:2},{a:1}], "a")', '[{"a":1},{"a":2}]'], ['sortBy([{n:"b"},{n:"a"}], "n")', '[{"n":"a"},{"n":"b"}]'], ['sortBy([], "a")', '[]']] },
  { day: 12, title: 'Train / test split', lang: 'python', marks: 10,
    prompt: 'Write a function split_data(data, ratio) that returns a tuple (train, test). The first int(len(data) * ratio) items are for training and the rest for testing.',
    starter: 'def split_data(data, ratio):\n    pass\n',
    tests: [['split_data([1,2,3,4,5,6,7,8,9,10], 0.8)', '([1, 2, 3, 4, 5, 6, 7, 8], [9, 10])'], ['split_data([1,2,3,4], 0.5)', '([1, 2], [3, 4])']] },
  { day: 12, title: 'Fill missing values', lang: 'python', marks: 10,
    prompt: 'Write a function fill_missing(values) that replaces every None with the mean of the numbers that are not None.',
    starter: 'def fill_missing(values):\n    pass\n',
    tests: [['fill_missing([1, None, 3])', '[1, 2.0, 3]'], ['fill_missing([None, 4, 6])', '[5.0, 4, 6]'], ['fill_missing([2, 2])', '[2, 2]']] },
  { day: 13, title: 'Mean squared error', lang: 'python', marks: 10,
    prompt: 'Write a function mse(y_true, y_pred) that returns the mean of the squared differences between true and predicted values.',
    starter: 'def mse(y_true, y_pred):\n    pass\n',
    tests: [['round(mse([1, 2, 3], [1, 2, 5]), 2)', '1.33'], ['mse([2, 2], [2, 2])', '0.0'], ['mse([0], [3])', '9.0']] },
  { day: 13, title: 'Predict with a line', lang: 'python', marks: 10,
    prompt: 'A linear model predicts y = w * x + b. Write a function predict_line(w, b, xs) that returns the list of predictions for every x in xs.',
    starter: 'def predict_line(w, b, xs):\n    pass\n',
    tests: [['predict_line(2, 1, [0, 1, 2])', '[1, 3, 5]'], ['predict_line(0.5, 0, [4])', '[2.0]'], ['predict_line(1, 1, [])', '[]']] },
  { day: 14, title: 'Accuracy score', lang: 'python', marks: 10,
    prompt: 'Write a function accuracy(y_true, y_pred) that returns the fraction of predictions that match the true labels.',
    starter: 'def accuracy(y_true, y_pred):\n    pass\n',
    tests: [['accuracy([1, 0, 1, 1], [1, 1, 1, 0])', '0.5'], ['accuracy([1, 1], [1, 1])', '1.0'], ['accuracy([0, 0], [1, 1])', '0.0']] },
  { day: 14, title: 'Euclidean distance', lang: 'python', marks: 10,
    prompt: 'Write a function euclidean(a, b) that returns the distance between two points given as lists of equal length. K-Means uses this idea.',
    starter: 'def euclidean(a, b):\n    pass\n',
    tests: [['euclidean([0, 0], [3, 4])', '5.0'], ['euclidean([1, 1], [1, 1])', '0.0'], ['round(euclidean([0, 0, 0], [1, 1, 1]), 3)', '1.732']] },
  { day: 15, title: 'Activation functions', lang: 'python', marks: 10,
    prompt: 'Write two functions: relu(x) returns x if x is positive, otherwise 0. sigmoid(x) returns 1 / (1 + e^(-x)). Use math.exp.',
    starter: 'import math\n\ndef relu(x):\n    pass\n\ndef sigmoid(x):\n    pass\n',
    tests: [['relu(-3)', '0'], ['relu(4)', '4'], ['sigmoid(0)', '0.5'], ['round(sigmoid(2), 3)', '0.881']] },
  { day: 16, title: 'Parse API features', lang: 'python', marks: 10,
    prompt: 'A request body arrives as JSON text like \'{"features": [1, 2, 3]}\'. Write parse_features(text) that returns the features as a list of floats. Use the json module.',
    starter: 'import json\n\ndef parse_features(text):\n    pass\n',
    tests: [['parse_features(\'{"features": [1, 2, 3]}\')', '[1.0, 2.0, 3.0]'], ['parse_features(\'{"features": []}\')', '[]']] },
  { day: 17, title: 'Confusion counts', lang: 'python', marks: 10,
    prompt: 'Write a function confusion_counts(y_true, y_pred) for labels 0 and 1. Return the tuple (tp, fp, fn, tn).',
    starter: 'def confusion_counts(y_true, y_pred):\n    pass\n',
    tests: [['confusion_counts([1, 0, 1, 1], [1, 1, 1, 0])', '(2, 1, 1, 0)'], ['confusion_counts([0, 0], [0, 0])', '(0, 0, 0, 2)'], ['confusion_counts([1, 1], [0, 0])', '(0, 0, 2, 0)']] },
];

// Quiz questions: [day, question, [options], index of correct option]
const q = (day, text, options, answer) => ({ day, text, options, answer, marks: 2 });
const questions = [
  q(1, 'Which function prints output to the screen in Python?', ['print()', 'echo()', 'console.log()', 'write()'], 0),
  q(1, 'What is the type of 3.0 in Python?', ['int', 'float', 'str', 'double'], 1),
  q(1, 'What does 7 // 2 give?', ['3.5', '4', '3', '1'], 2),
  q(1, 'Which is a valid variable name?', ['2name', 'my-name', 'class', 'my_name'], 3),

  q(2, 'How many times does a loop over range(3) run?', ['2', '3', '4', 'Forever'], 1),
  q(2, 'Which keyword stops a loop immediately?', ['stop', 'continue', 'break', 'exit'], 2),
  q(2, 'What does 5 > 3 and 2 > 4 evaluate to?', ['False', 'True', 'None', 'Error'], 0),
  q(2, 'Which keyword is used for an "else if" branch?', ['elseif', 'else if', 'otherwise', 'elif'], 3),

  q(3, 'Which structure stores key and value pairs?', ['list', 'dictionary', 'tuple', 'set'], 1),
  q(3, 'What does len([1, 2, 3]) return?', ['2', '4', '3', 'Error'], 2),
  q(3, 'Which structure removes duplicates automatically?', ['set', 'list', 'tuple', 'string'], 0),
  q(3, 'Which keyword defines a function?', ['func', 'function', 'lambda', 'def'], 3),

  q(4, 'By convention, what is the first parameter of an instance method?', ['this', 'self', 'cls', 'me'], 1),
  q(4, 'Which block runs whether or not an exception happens?', ['try', 'except', 'finally', 'else'], 2),
  q(4, 'Which mode opens a file for reading text?', ['"r"', '"w"', '"a"', '"x"'], 0),
  q(4, 'Which keyword creates a class?', ['object', 'struct', 'define', 'class'], 3),

  q(5, 'What is NumPy mainly used for?', ['Building web pages', 'Fast numerical arrays', 'Sending email', 'Drawing windows'], 1),
  q(5, 'In Pandas, a table with rows and columns is called a:', ['DataFrame', 'Series', 'Array', 'Tuple'], 0),
  q(5, 'Which Git command saves staged changes with a message?', ['git push', 'git add', 'git commit -m', 'git clone'], 2),
  q(5, 'Which Git command uploads your commits to GitHub?', ['git pull', 'git init', 'git status', 'git push'], 3),

  q(6, 'What is a good first step with a messy dataset?', ['Train a model straight away', 'Clean it and check for missing values', 'Delete half of it', 'Ignore the errors'], 1),
  q(6, 'Which standard Python module reads CSV files?', ['csv', 'sheet', 'table', 'excel'], 0),
  q(6, 'What does " hi ".strip() return?', ['" HI "', '"hi"', '" hi"', '"ih"'], 1),
  q(6, 'Why should a project have a README?', ['Python requires it', 'It makes code run faster', 'It explains what the project does and how to run it', 'It hides bugs'], 2),

  q(7, 'Which tag is used for the main page heading?', ['<h1>', '<p>', '<head>', '<title>'], 0),
  q(7, 'Which CSS property changes the text colour?', ['font-color', 'text-color', 'fg', 'color'], 3),
  q(7, 'Which CSS feature lays items out in flexible rows or columns?', ['marquee', 'flexbox', 'blink', 'frameset'], 1),
  q(7, 'What does a responsive layout do?', ['Needs no CSS', 'Works only on phones', 'Adapts to different screen sizes', 'Loads images twice'], 2),

  q(8, 'Which keyword declares a constant in ES6?', ['var', 'let', 'const', 'static'], 2),
  q(8, 'What does === check in JavaScript?', ['Value only', 'Value and type', 'Assignment', 'Memory address'], 1),
  q(8, 'Which array method adds an item at the end?', ['pop', 'shift', 'unshift', 'push'], 3),
  q(8, 'What does fetch() return?', ['A Promise', 'A string', 'A number', 'An array'], 0),

  q(9, 'Which HTTP method is normally used to create a resource?', ['GET', 'POST', 'DELETE', 'HEAD'], 1),
  q(9, 'Which status code means "Not Found"?', ['200', '301', '500', '404'], 3),
  q(9, 'What is Express?', ['A Node.js web framework', 'A database', 'A browser', 'A CSS library'], 0),
  q(9, 'What does GET /students/5 usually do in a REST API?', ['Deletes student 5', 'Creates student 5', 'Returns student 5', 'Renames student 5'], 2),

  q(10, 'What does CRUD stand for?', ['Create, Read, Update, Delete', 'Copy, Run, Undo, Debug', 'Connect, Route, Use, Deploy', 'Create, Run, Update, Display'], 0),
  q(10, 'Why should passwords be hashed?', ['To make login faster', 'To shorten them', 'So plain passwords are never stored', 'To help search engines'], 2),
  q(10, 'Which of these is a NoSQL database?', ['MySQL', 'MongoDB', 'PostgreSQL', 'SQLite'], 1),
  q(10, 'What does the SQL WHERE clause do?', ['Sorts rows', 'Joins tables', 'Deletes a table', 'Filters rows'], 3),

  q(11, 'What should you do before deploying a web app?', ['Test the main flows and remove secrets from the code', 'Delete the tests', 'Turn off all error messages', 'Nothing'], 0),
  q(11, 'Where should API keys and secrets be kept?', ['In front-end JavaScript', 'In the page URL', 'In environment variables', 'In the README'], 2),
  q(11, 'Which command shows the status of your Git changes?', ['git show', 'git status', 'git view', 'git look'], 1),
  q(11, 'What does "deploying" an app mean?', ['Deleting old code', 'Writing CSS', 'Compiling Python', 'Making it available to users on a server'], 3),

  q(12, 'Machine learning is best described as:', ['Writing explicit rules for every case', 'Learning patterns from data', 'Only controlling robots', 'A type of database'], 1),
  q(12, 'Which is an example of supervised learning?', ['Grouping unlabelled customers', 'Predicting house prices from labelled examples', 'Compressing a file', 'Sorting a list'], 1),
  q(12, 'Why do we split data into train and test sets?', ['To measure performance on unseen data', 'To make the data bigger', 'To remove features', 'To speed up Python'], 0),
  q(12, 'What is a "feature" in machine learning?', ['A bug in the model', 'The final answer only', 'A Python library', 'An input variable the model learns from'], 3),

  q(13, 'Predicting a continuous number is called:', ['Classification', 'Clustering', 'Regression', 'Labelling'], 2),
  q(13, 'Deciding whether an email is spam or not spam is:', ['Regression', 'Classification', 'Scaling', 'Compression'], 1),
  q(13, 'Which library offers LinearRegression and train_test_split?', ['Express', 'scikit-learn', 'Flask', 'Requests'], 1),
  q(13, 'What is overfitting?', ['The model is too simple', 'Training finishes too fast', 'The model memorises training data and does badly on new data', 'The data is too small to load'], 2),

  q(14, 'What is accuracy?', ['Correct predictions divided by total predictions', 'Total predictions divided by correct ones', 'The number of features', 'The training time'], 0),
  q(14, 'K-Means is a type of:', ['Supervised classification', 'Unsupervised clustering', 'A database', 'A web server'], 1),
  q(14, 'What does a confusion matrix show?', ['Model weights', 'Dataset size', 'Learning rate', 'Counts of correct and wrong predictions per class'], 3),
  q(14, 'Which metrics matter most when one class is very rare?', ['Accuracy alone', 'File size', 'Precision and recall', 'Number of rows'], 2),

  q(15, 'A neural network is made of:', ['Layers of connected neurons', 'Only if-else rules', 'HTML pages', 'SQL tables'], 0),
  q(15, 'What does an activation function add?', ['Storage', 'Non-linearity', 'Speed limits', 'Comments'], 1),
  q(15, 'What is one full pass over the training data called?', ['A node', 'A label', 'An epoch', 'A route'], 2),
  q(15, 'Keras (inside TensorFlow) is used to:', ['Style web pages', 'Send emails', 'Manage Git branches', 'Build and train neural networks'], 3),

  q(16, 'Why wrap a trained model in an API?', ['So other apps can ask it for predictions', 'To make the model bigger', 'To delete the training data', 'To avoid testing'], 0),
  q(16, 'Which data format do web APIs commonly use?', ['BMP', 'JSON', 'MP3', 'EXE'], 1),
  q(16, 'Which Python frameworks can serve a model as an API?', ['NumPy and Pandas', 'Git and GitHub', 'FastAPI and Flask', 'HTML and CSS'], 2),
  q(16, 'What is saving a trained model to a file so it can be loaded later called?', ['Linting', 'Forking', 'Minifying', 'Persisting the model'], 3),

  q(17, 'A good demo starts with:', ['Every line of code', 'The problem and who it helps', 'A blank slide', 'An apology'], 1),
  q(17, 'What should a capstone README include?', ['Only your name', 'Nothing', 'The problem, setup steps, how to use it and results', 'Passwords'], 2),
  q(17, 'Why mention limits and future improvements?', ['It shows honest evaluation', 'It lowers your marks', 'It hides bugs', 'Python requires it'], 0),
  q(17, 'What does MVP stand for?', ['Most Valued Player', 'Maximum Value Process', 'Main View Page', 'Minimum Viable Product'], 3),
];

const undertaking = {
  title: 'Undertaking by Student',
  intro: 'I, the undersigned student, give this undertaking to Neuronix Technology ("Neuronix") for my participation in its 17-day Python to AI/ML Internship and Training Workshop (the "Program"). I understand that Neuronix is relying on this undertaking to accept me into the Program.',
  clauses: [
    ['Voluntary participation', 'I take part in the Program voluntarily, at my own cost and at my own risk.'],
    ["Neuronix's discretion", "Neuronix may accept or reject any student, and may change, postpone, shorten or cancel any batch, session or activity at any time. Its decisions on selection, schedule, content and evaluation are final."],
    ['Fees', 'I will pay any fee announced before enrolment, whether it is collected by Neuronix or by Shams-Noor Technologies. I understand that a fee is not refundable once the batch has started.'],
    ['No stipend, no employment', 'I will not be paid a stipend, salary or any other sum unless Neuronix agrees in writing. My participation does not create an employment relationship, and I have no right to a job, internship or placement at Neuronix.'],
    ['Certificate', 'A completion certificate is issued only if I meet the Program requirements. It may be withheld or withdrawn if I am guilty of misconduct. Neuronix does not guarantee employment, placement or any other outcome.'],
    ['Training and guidance', 'I understand that training is given in groups, with periodic guidance and reviews from Neuronix staff, and that no dedicated mentor is assigned to me.'],
    ['Attendance and conduct', "I will attend regularly and on time, follow Neuronix's working rules as updated from time to time, and obey my college's code of conduct throughout the Program. I will not harass, discriminate against or abuse anyone on any ground, including gender, caste, religion, disability or place of origin."],
    ['Systems and equipment', "I will use only the devices, accounts and systems that Neuronix authorises, and I will take proper care of its equipment, materials and premises."],
    ['Confidentiality', "I will keep confidential all non-public business, technical and personal information of Neuronix and its clients that I learn through the Program. This includes code, data, methods, pricing, plans and client details. I will use it only for the Program. Before I get access to any client, project or system information, I will sign Neuronix's confidentiality undertaking. This duty continues for five years after the Program ends."],
    ['No copying or sharing', "I will not copy, download, photograph, share or post Neuronix code, data, documents, passwords or client details outside Neuronix's systems without its written permission. I will report any suspected breach at once, and I will return or delete Neuronix material whenever it asks."],
    ['Ownership of my work', 'All work, code, designs, documents and other output that I create in the course of the Program belongs exclusively to Neuronix. I assign to Neuronix all rights in that output, and I will sign any document that Neuronix reasonably asks for to confirm this. I will not claim any right in it. I may show or publish my work as part of a portfolio only if Neuronix allows it in writing.'],
    ['Neuronix tools and material', "Neuronix's software, tools, code, methods, training material, project data and branding remain its exclusive property. I will not copy, reverse engineer, resell or share them. I may use them only for the training and projects that Neuronix approves."],
    ['College projects', "If I use anything from the Program in an academic project, report or thesis, I will not include Neuronix's confidential information or client material without its written approval. I will acknowledge Neuronix where it supplied material or guidance."],
    ['Social media and use of name', "I will not post Neuronix project details, client names or screenshots on social media or elsewhere without its written approval. I will not speak on Neuronix's behalf, and I will not use its name, logo or trademarks without its written consent."],
    ['Photos and videos', 'I allow Neuronix to take photographs and videos of me during the Program. I allow it to use them, with my name and college, on its website, social media, brochures and presentations, free of charge.'],
    ['Personal data', 'I consent to Neuronix collecting, storing and using my personal details and my attendance and evaluation records to run the Program. I consent to it sharing them with my college and with Shams-Noor Technologies for the Program, and disclosing them where the law requires.'],
    ['Safety and medical cover', "I am responsible for my own health, safety and belongings. I will arrange my own accident and medical cover and bear its cost. Neuronix is not liable for personal injury, illness, accident, or loss of or damage to my belongings during the Program, except where it is caused by Neuronix's wilful misconduct. Neuronix is not responsible for any medical or related expense."],
    ['My responsibility and compensation', "I am responsible for my own acts and omissions. I will compensate Neuronix for, and protect it against, any loss, damage, claim, cost or expense, including reasonable legal costs, that arises from my acts or omissions or from my breach of this undertaking. This includes damage to its equipment, systems or reputation, but not loss caused by Neuronix's wilful misconduct."],
    ["Limit on Neuronix's liability", "Training material and guidance are given in good faith, as they are and without any warranty. Neuronix is not liable to me for indirect or consequential loss or loss of profit. To the extent the law allows, its total liability to me for any reason is limited to the fee, if any, that I paid to Neuronix."],
    ['Removal from the Program', 'Neuronix may refuse, suspend or end my participation immediately and without any liability if I commit misconduct, breach confidentiality, misuse its systems or equipment, or raise a safety concern. It may inform my college of the reason. Any fee I have paid will not be refunded, and my certificate may be withheld.'],
    ['Continuing effect', 'This undertaking continues to bind me after the Program ends. If any part of it is held invalid, the rest stays in force. A delay by Neuronix in enforcing any right is not a waiver of it.'],
    ['Governing law', 'This undertaking is governed by the laws of India. The courts at Vijayapura (Bijapur), Karnataka, have jurisdiction over any dispute arising from it.'],
  ],
};


// Assignments (separate from quizzes and projects). Edit in Admin > Content > Assignments.
const assignments = [
  { day: 3, title: 'Student marks program', kind: 'link', marks: 20, dueOffset: 1,
    description: 'Write a Python program that stores marks for five students in a dictionary and prints the average, highest and lowest mark. Push it to GitHub and paste the link.' },
  { day: 5, title: 'Your first Git repository', kind: 'link', marks: 20, dueOffset: 1,
    description: 'Create a GitHub repository with a README and at least three commits. Paste the repository link.' },
  { day: 8, title: 'Personal landing page', kind: 'link', marks: 20, dueOffset: 1,
    description: 'Build a responsive one-page website about yourself with HTML, CSS and a little JavaScript. Paste the GitHub or live link.' },
  { day: 10, title: 'Design a REST API', kind: 'text', marks: 20, dueOffset: 1,
    description: 'Choose an app idea (for example a library or a canteen). List five REST endpoints with the method, path and what each returns. Write your answer in the box.' },
  { day: 13, title: 'Predict house prices', kind: 'link', marks: 20, dueOffset: 1,
    description: 'Train a LinearRegression model on a small dataset of your choice and report its error. Paste your notebook or GitHub link.' },
  { day: 15, title: 'Explain a neural network', kind: 'text', marks: 20, dueOffset: 1,
    description: 'In your own words (150 words), explain neurons, layers and activation functions to a friend who has never studied AI.' },
];

// Badges are worked out from student activity. See db.js (badgesFor).
const levels = [
  { xp: 0, name: 'Rookie' }, { xp: 60, name: 'Coder' }, { xp: 160, name: 'Builder' },
  { xp: 320, name: 'Hacker' }, { xp: 520, name: 'ML Explorer' }, { xp: 800, name: 'Neuronix Pro' },
];

// Default class timetable. Dates and times are editable in Admin > Schedule.
const defaults = { startTime: '10:00', endTime: '16:00', trainer: 'Neuronix trainer', mode: 'Offline' };
const officeHours = [1, 2, 3, 4, 5, 6].map(w => ({ weekday: w, start: '16:00', end: '17:00', trainer: 'Neuronix trainer', topic: 'Doubt clearing', mode: 'Offline' }));

// Final test (stored as quiz questions with day = 18). Covers the whole internship. The admin can edit these on the Content page.
const FINAL_DAY = 1000; // the final test is stored as quiz questions on this "day"
const fq = (text, options, answer) => ({ day: FINAL_DAY, text, options, answer, marks: 2 });
const finalQuestions = [
  fq('What does len([1, 2, 3]) return in Python?', ['2', '3', '4', 'It raises an error'], 1),
  fq('Which Python data type is unordered and stores unique items only?', ['list', 'tuple', 'set', 'str'], 2),
  fq('What is printed by: for i in range(1, 4): print(i, end=" ")', ['1 2 3', '0 1 2 3', '1 2 3 4', '0 1 2'], 0),
  fq('Which keyword is used to handle an exception in Python?', ['catch', 'except', 'handle', 'rescue'], 1),
  fq('In OOP, what is __init__ used for?', ['To delete an object', 'To initialise a new object', 'To import a module', 'To define a loop'], 1),
  fq('Which Pandas method shows the first 5 rows of a DataFrame?', ['df.top()', 'df.first()', 'df.head()', 'df.start()'], 2),
  fq('Which Git command saves your staged changes to the local history?', ['git push', 'git commit', 'git clone', 'git add'], 1),
  fq('Which HTML tag is used for the largest heading?', ['<head>', '<h6>', '<h1>', '<heading>'], 2),
  fq('Which CSS feature lets a layout adapt to different screen widths?', ['Media queries', 'Comments', 'Selectors only', 'Inline alerts'], 0),
  fq('What does const mean in JavaScript?', ['The variable can never be read', 'The variable cannot be reassigned', 'The variable is global', 'The variable is a function'], 1),
  fq('Which method sends an HTTP request from the browser in modern JavaScript?', ['fetch()', 'send()', 'request()', 'ajaxCall()'], 0),
  fq('Which HTTP method is normally used to create a new resource in a REST API?', ['GET', 'POST', 'DELETE', 'HEAD'], 1),
  fq('Why should passwords be stored hashed in a database?', ['To make queries faster', 'So that a leaked database does not reveal real passwords', 'To save disk space', 'Because SQL requires it'], 1),
  fq('Which type of machine learning predicts a continuous number such as a house price?', ['Classification', 'Regression', 'Clustering', 'Tokenisation'], 1),
  fq('Why do we split data into training and test sets?', ['To make the model train faster', 'To check how the model performs on data it has not seen', 'To remove missing values', 'To reduce the number of features'], 1),
  fq('A model scores 99% on training data but 60% on test data. What is this called?', ['Underfitting', 'Overfitting', 'Normalisation', 'Good generalisation'], 1),
  fq('Which algorithm groups unlabelled data into clusters?', ['Linear regression', 'K-Means', 'Logistic regression', 'Naive accuracy'], 1),
  fq('In a neural network, what does an activation function such as ReLU do?', ['Stores the dataset', 'Adds non-linearity to the network', 'Splits the data', 'Saves the model to disk'], 1),
  fq('What is the main reason to serve a trained model through an API?', ['So other apps can send data and get predictions', 'To make the model smaller', 'To avoid training', 'To remove the need for data'], 0),
  fq('Accuracy is calculated as:', ['Wrong predictions / total predictions', 'Correct predictions / total predictions', 'True positives only', 'Mean of the features'], 1),
];

module.exports = { FINAL_DAY, finalQuestions, milestones, days, challenges, questions, undertaking, assignments, levels, defaults, officeHours };

// Starter practice questions (the admin can add, edit and remove them under Settings).
const pq = (level, title, prompt, starter, tests) => ({ level, title, prompt, starter, tests });
module.exports.practice = [
  pq('easy', 'Add two numbers', 'Write add(a, b) that returns the sum.', 'def add(a, b):\n    pass\n', [['add(2, 3)', '5'], ['add(-1, 1)', '0']]),
  pq('easy', 'Even or odd', 'Write is_even(n) that returns True when n is even.', 'def is_even(n):\n    pass\n', [['is_even(4)', 'True'], ['is_even(7)', 'False']]),
  pq('easy', 'Count vowels', 'Write vowels(s) that returns how many vowels are in s.', 'def vowels(s):\n    pass\n', [["vowels('python')", '1'], ["vowels('AEiou')", '5']]),
  pq('medium', 'Reverse the words', 'Write rev(s) that returns the words of s in reverse order.', 'def rev(s):\n    pass\n', [["rev('I love code')", "'code love I'"], ["rev('hi')", "'hi'"]]),
  pq('medium', 'Second largest', 'Write second(nums) that returns the second largest different number.', 'def second(nums):\n    pass\n', [['second([1, 5, 3])', '3'], ['second([9, 9, 4])', '4']]),
  pq('medium', 'Word frequency', 'Write freq(s) that returns a dictionary of word counts.', 'def freq(s):\n    pass\n', [["freq('a b a')", "{'a': 2, 'b': 1}"], ["freq('x')", "{'x': 1}"]]),
  pq('hard', 'Balanced brackets', 'Write balanced(s) that returns True when (), [] and {} are correctly matched.', 'def balanced(s):\n    pass\n', [["balanced('{[()]}')", 'True'], ["balanced('([)]')", 'False'], ["balanced('((')", 'False']]),
  pq('hard', 'Longest unique substring', 'Write longest(s) that returns the length of the longest substring without repeated characters.', 'def longest(s):\n    pass\n', [["longest('abcabcbb')", '3'], ["longest('bbbb')", '1'], ["longest('pwwkew')", '3']]),
  pq('hard', 'Merge intervals', 'Write merge(v) that merges overlapping [start, end] pairs and returns them sorted.', 'def merge(v):\n    pass\n', [['merge([[1,3],[2,6],[8,10]])', '[[1, 6], [8, 10]]'], ['merge([[1,4],[4,5]])', '[[1, 5]]']]),
];
