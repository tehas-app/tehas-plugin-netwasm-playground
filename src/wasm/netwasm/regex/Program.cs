using System;
using System.Text.RegularExpressions;

var pattern = new Regex(@"(?<name>[A-Za-z]+):(?<score>[0-9]+)");
string input = "Ada:42, Grace:99";

foreach (Match match in pattern.Matches(input))
{
    Console.WriteLine($"{match.Groups["name"].Value}: {match.Groups["score"].Value}");
}

Console.WriteLine(pattern.Replace(input, "${name} scored ${score}"));
