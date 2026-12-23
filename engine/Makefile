CXX = g++
CXXFLAGS = -std=c++17 -O2 -Wall -Wextra

SRC = simulator.cpp topology.cpp main.cpp
OBJ = $(SRC:.cpp=.o)
BRIDGE_SRC = simulator.cpp topology.cpp bridge_main.cpp
BRIDGE_OBJ = $(BRIDGE_SRC:.cpp=.o)
TARGET = netguard
BRIDGE_TARGET = netguard_bridge

all: $(TARGET) $(BRIDGE_TARGET)

$(TARGET): $(OBJ)
	$(CXX) $(CXXFLAGS) -o $(TARGET) $(OBJ)

$(BRIDGE_TARGET): $(BRIDGE_OBJ)
	$(CXX) $(CXXFLAGS) -o $(BRIDGE_TARGET) $(BRIDGE_OBJ)

%.o: %.cpp
	$(CXX) $(CXXFLAGS) -c $< -o $@

clean:
	rm -f $(OBJ) $(BRIDGE_OBJ) $(TARGET) $(BRIDGE_TARGET)

.PHONY: all clean
