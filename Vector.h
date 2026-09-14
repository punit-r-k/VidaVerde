#ifndef VECTOR_H
#define VECTOR_H

#include <algorithm> // std::random_access_iterator_tag
#include <cstddef> // size_t
#include <stdexcept> // std::out_of_range
#include <type_traits> // std::is_same

template <class T>
class Vector {
public:
    class iterator;
private:
    T* array;
    size_t _capacity, _size;

    // You may want to write a function that grows the vector by double
    void grow() { 
        /* TODO */
        if (array == nullptr){
            _capacity += 1;
        } else {
            _capacity *= 2;
        }
        T* new_arr = new T[_capacity];
        // new_arr = std::move(this->array);
        for(size_t i = 0; i < _size; i++) {
            new_arr[i] = std::move(array[i]);
        }
        delete[] array;
        array = new_arr;
        //delete[] new_arr;
    }

public:
    Vector() noexcept { /* TODO */ 
        array = nullptr;
        _capacity = 0;
        _size = 0;
    }
    Vector(size_t count, const T& value) { /* TODO */ 
        array = new T[count];
        for (size_t i = 0; i < count; i++){
            array[i] = value;
        }
        _capacity = count;
        _size = count;
    }

    // explicit prevents accidental conversions like Vector<int> v = 5;
    explicit Vector(size_t count) { /* TODO */ 
        array = new T[count];
        for (size_t i = 0; i < count; i++){
            array[i] = T();
        }
        _capacity = count;
        _size = count;
    }
    Vector(const Vector& other) { /* TODO */ 
        array = new T[other.size()];
        for (size_t i = 0; i < other.size(); i++){
            array[i] = other[i];
        }
        _capacity = other.capacity();
        _size = other.size();
    }
    Vector(Vector&& other) noexcept { /* TODO */
        _capacity = other.capacity();
        _size = other.size();
        this->array = std::move(other.array);
    }

    ~Vector() { /* TODO */ 
        delete[] array;    
    }

    Vector& operator=(const Vector& other) { /* TODO */ 
        if (this->array = other.array) {
            return *this; // why not this?
        }
        delete[] this->array;
        array = new T[other.capacity()];
        for (size_t i = 0; i < other.size(); i++){
            array[i] = other[i];
        }
        _capacity = other.capacity();
        _size = other.size();
    }
    Vector& operator=(Vector&& other) noexcept { /* TODO */ }

    iterator begin() noexcept { /* TODO */ 
        return iterator(array); }
    iterator end() noexcept { /* TODO */ 
        iterator i = iterator(array);
        for (size_t j = 0; j < _size; j++){ i++; }
        return i;}

    // nodiscard warns if you call this function and ignore its return value.
    // Does not affect implementation.
    [[nodiscard]] bool empty() const noexcept { /* TODO */ 
        if (_size == 0) {
            return true;
        }
    }
    size_t size() const noexcept { /* TODO */ 
        return _size;}
    size_t capacity() const noexcept { /* TODO */ 
        return _capacity;}

    T& at(size_t pos) { /* TODO */ 
        if (pos >= _size) {
            throw std::out_of_range("index out of bounds");
        }
        return this->array[pos];
    }
    const T& at(size_t pos) const { /* TODO */ 
        if (pos >= _size) {
            throw std::out_of_range("index out of bounds");
        }
        return this->array[pos];
    }
    T& operator[](size_t pos) { /* TODO */ 
        if (pos >= _size) {
            throw std::out_of_range("index out of bounds");
        }
        return this->array[pos];}
    const T& operator[](size_t pos) const { /* TODO */ 
        if (pos >= _size) {
            throw std::out_of_range("index out of bounds");
        }
        return this->array[pos];}
    T& front() { /* TODO */ 
        return this->array[0];
    }
    const T& front() const { /* TODO */ 
        return this->array[0];
    }
    T& back() { /* TODO */ 
        return this->array[size()-1];    
    }
    const T& back() const { /* TODO */ 
        return this->array[size()-1];
    }

    void push_back(const T& value) { /* TODO */ 
        insert(end(), value);
    }
    void push_back(T&& value) { /* TODO */insert(end(), std::move(value)); }
    void pop_back() { /* TODO */ }

    iterator insert(iterator pos, const T& value) { /* TODO */ 
        auto i = pos - this->begin();
        if (_size == _capacity) { 
            pos = iterator();
            grow(); 
        }

        iterator cPos = this->begin() + i;

        for (auto j = this->end(); j != cPos; --j){
            *j = std::move(*(j-1));
        }
        *cPos = (value);
        _size++;
        return cPos;
    }
    iterator insert(iterator pos, T&& value) { /* TODO */ 
        auto i = pos - this->begin();
        if (_size == _capacity) { 
            pos = iterator();
            grow(); 
        }

        iterator cPos = this->begin() + i;

        for (auto j = this->end(); j != cPos; --j){
            *j = std::move(*(j-1));
        }
        *cPos = std::move(value);
        _size++;
        return cPos;
    }
    iterator insert(iterator pos, size_t count, const T& value) { /* TODO */ 
        auto i = pos - this->begin();

        while (_size + count >= _capacity) { grow(); }
        iterator cPos = this->begin() + i;

        for (size_t j = 0; j < count; j++){
            for (auto k = this->end(); k != cPos; --k){
            *k = std::move(*(k-1));
        }
        *cPos = value;
        _size++;
        }
        
        return cPos;
    }
    iterator erase(iterator pos) { /* TODO */ }
    iterator erase(iterator first, iterator last) { /* TODO */ }

    class iterator {
    public:
    // NOTE: Type Aliases
    // These let you write code using English terms as type names to help you understand the code.
    // T& and refrence can be used interchangeably and you are not required to use the aliases.
    // (try to be consistent however)
        using iterator_category = std::random_access_iterator_tag;
        using value_type        = T;
        using difference_type   = ptrdiff_t;
        using pointer           = T*;
        using reference         = T&;
    private:
        // Points to some element in the vector (or nullptr)
        T* _ptr;

    public:
        iterator() { /* TODO */ _ptr = nullptr;}
        explicit iterator(T* ptr) { /* TODO */ _ptr = ptr; }

        // This assignment operator is done for you, please do not add more
        iterator& operator=(const iterator&) noexcept = default;

        [[nodiscard]] reference operator*() const noexcept { /* TODO */ return *_ptr;}
        [[nodiscard]] pointer operator->() const noexcept { /* TODO */ return _ptr;}

        // Prefix Increment: ++a
        iterator& operator++() noexcept { /* TODO */ 
        _ptr++;
        return *this;}
        // Postfix Increment: a++
        iterator operator++(int) noexcept { /* TODO */ 
            iterator cpy_ptr = *this;
            _ptr++;
            return cpy_ptr;}
        // Prefix Decrement: --a
        iterator& operator--() noexcept { /* TODO */ 
            _ptr--;
            return *this;}
        // Postfix Decrement: a--
        iterator operator--(int) noexcept { /* TODO */ 
            iterator cpy_ptr = *this;
            _ptr--;
            return cpy_ptr;}

        iterator& operator+=(difference_type offset) noexcept { /* TODO */ 
            _ptr += offset;
            return *this;}
        [[nodiscard]] iterator operator+(difference_type offset) const noexcept { /* TODO */ 
            return iterator(_ptr + offset);}

        iterator& operator-=(difference_type offset) noexcept { /* TODO */ 
            _ptr -= offset;
            return *this;}
        [[nodiscard]] iterator operator-(difference_type offset) const noexcept { /* TODO */ 
            return iterator(_ptr - offset);}
        [[nodiscard]] difference_type operator-(const iterator& rhs) const noexcept { /* TODO */ 
            return _ptr - rhs._ptr;
        }

        [[nodiscard]] reference operator[](difference_type offset) const noexcept { /* TODO */ 
            return *(_ptr + offset);}

        [[nodiscard]] bool operator==(const iterator& rhs) const noexcept { /* TODO */ 
            return _ptr == rhs._ptr;}
        [[nodiscard]] bool operator!=(const iterator& rhs) const noexcept { /* TODO */ 
            return _ptr != rhs._ptr;}
        [[nodiscard]] bool operator<(const iterator& rhs) const noexcept { /* TODO */ 
            return _ptr < rhs._ptr;}
        [[nodiscard]] bool operator>(const iterator& rhs) const noexcept { /* TODO */ 
            return _ptr > rhs._ptr;}
        [[nodiscard]] bool operator<=(const iterator& rhs) const noexcept { /* TODO */ 
            return _ptr <= rhs._ptr;}
        [[nodiscard]] bool operator>=(const iterator& rhs) const noexcept { /* TODO */ 
            return _ptr >= rhs._ptr;}
    };


    void clear() noexcept { /* TODO */ }
};

// This ensures at compile time that the deduced argument _Iterator is a Vector<T>::iterator
// There is no way we know of to back-substitute template <typename T> for external functions
// because it leads to a non-deduced context
namespace {
    template <typename _Iterator>
    using is_vector_iterator = std::is_same<typename Vector<typename _Iterator::value_type>::iterator, _Iterator>;
}

template <typename _Iterator, bool _enable = is_vector_iterator<_Iterator>::value>
[[nodiscard]] _Iterator operator+(typename _Iterator::difference_type offset, _Iterator const& iterator) noexcept { /* TODO */ }

#endif
