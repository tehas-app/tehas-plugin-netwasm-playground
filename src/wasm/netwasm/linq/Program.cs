using System;
using System.Linq;

int[] numbers = [1, 2, 3, 4, 5, 6];
int evenSum = numbers
    .Where(number => number % 2 == 0)
    .Select(number => number * 10)
    .Sum();

Console.WriteLine($"Even sum: {evenSum}");
