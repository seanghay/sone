import { Column, Text } from "sone";

const dishes = [
  ["អាម៉ុកត្រី", "Fish amok", "$6.50"],
  ["ឡុកឡាក់", "Beef lok lak", "$7.00"],
  ["នំបញ្ចុក", "Nom banh chok", "$3.50"],
  ["បាយសាច់ជ្រូក", "Pork and rice", "$3.00"],
];

export default Column(
  Text("ម៉ឺនុយ").font("Moul").size(34).lineHeight(1.8).color("#e8452c"),
  Text(dishes.map((dish) => dish.join("\t")).join("\n"))
    .size(20)
    .lineHeight(2)
    .tabStops(170, 440)
    .tabLeader("."),
)
  .gap(8)
  .padding(40)
  .bg("white");
