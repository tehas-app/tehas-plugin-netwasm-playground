using System;
using System.IO.Hashing;
using System.Text;

byte[] data = Encoding.UTF8.GetBytes("123456789");
uint checksum = Crc32.HashToUInt32(data);
Console.WriteLine($"CRC32: {checksum:X8}");
